// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.10;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

// @title Staking - Synthetix style staking contract with lock period
// @author quicklybly

// todo recover function
contract Staking is Ownable, ReentrancyGuard {

    using SafeERC20 for IERC20;

    IERC20 public immutable stakingToken;
    IERC20 public immutable rewardToken;

    uint256 public immutable rewardAmount;
    uint256 public immutable rewardsDuration;
    uint256 public immutable lockDuration;
    uint256 public immutable rewardRate;

    uint256 public periodFinish;
    uint256 public lastUpdateTime;
    uint256 public rewardPerTokenStored;

    uint256 public totalStaked;

    mapping(address => uint256) public balances;
    mapping(address => uint256) public userRewardPerTokenPaid;
    mapping(address => uint256) public rewards;
    mapping(address => uint256) public unlockTime;

    event Started(uint256 periodFinish);
    event Staked(address indexed user, uint256 amount, uint256 unlockAt);
    event Withdrawn(address indexed user, uint256 amount);
    event RewardPaid(address indexed user, uint256 reward);
    event EmergencyWithdrawn(address indexed user, uint256 amount);

    constructor(
        address _stakingToken,
        address _rewardToken,
        uint256 _rewardAmount,
        uint256 _rewardsDuration,
        uint256 _lockDuration
    ) Ownable(msg.sender){
        require(_stakingToken != address(0), "Zero staking token");
        require(_rewardToken != address(0), "Zero reward token");
        require(_rewardsDuration > 0, "Zero duration");
        require(_rewardAmount >= _rewardsDuration, "Reward too small");

        stakingToken = IERC20(_stakingToken);
        rewardToken = IERC20(_rewardToken);

        rewardAmount = _rewardAmount;
        rewardsDuration = _rewardsDuration;
        lockDuration = _lockDuration;

        rewardRate = _rewardAmount / _rewardsDuration;
    }

    modifier updateReward(address account) {
        rewardPerTokenStored = rewardPerToken();
        lastUpdateTime = lastTimeRewardApplicable();

        if (account != address(0)) {
            rewards[account] = earned(account);
            userRewardPerTokenPaid[account] = rewardPerTokenStored;
        }
        _;
    }

    // @return true if staking has been started
    function isStarted() public view returns(bool) {
        return periodFinish != 0;
    }

    // @return min(block.timestamp, periodFinish) or 0 if not started
    function lastTimeRewardApplicable() public view returns (uint256) {
        if (periodFinish == 0) {
            return 0;
        }
        return block.timestamp < periodFinish ? block.timestamp : periodFinish;
    }

    // @return current reward per token
    function rewardPerToken() public view returns (uint256) {
        if (periodFinish == 0) {
            return 0;
        }

        if (totalStaked == 0) {
            return rewardPerTokenStored;
        }

        return
            rewardPerTokenStored + ((lastTimeRewardApplicable() - lastUpdateTime) * rewardRate * 1e18) / totalStaked;
    }

    // @return how much reward an account has earned
    function earned(address account) public view returns (uint256) {
        return (balances[account] * (rewardPerToken() - userRewardPerTokenPaid[account])) / 1e18 + rewards[account];
    }

    // @return seconds until user can withdraw
    function timeUntilUnlock(address account) public view returns (uint256) {
        if (block.timestamp >= unlockTime[account]) {
            return 0;
        }
        return unlockTime[account] - block.timestamp;
    }

    // @notice Starts reward distribution period.
    //         MUST be called after transferring `rewardAmount` of rewardToken to this contract
    function start() external onlyOwner {
        require(periodFinish == 0, "Already started");
        require(
            rewardToken.balanceOf(address(this)) >= rewardAmount,
            "Insufficient rewards in contract"
        );

        lastUpdateTime = block.timestamp;
        periodFinish = block.timestamp + rewardsDuration;

        emit Started(periodFinish);
    }

    // @notice stake tokens
    function stake(uint256 amount) external nonReentrant updateReward(msg.sender) {
        require(isStarted(), "Not started yet");
        require(block.timestamp < periodFinish, "Already finished");
        require(amount > 0, "Cannot stake 0");

        totalStaked += amount;
        balances[msg.sender] += amount;
        unlockTime[msg.sender] = block.timestamp + lockDuration;

        stakingToken.safeTransferFrom(msg.sender, address(this), amount);

        emit Staked(msg.sender, amount, unlockTime[msg.sender]);
    }

    // @notice withdraw tokens
    function withdraw(uint256 amount) public nonReentrant updateReward(msg.sender) {
        require(amount > 0, "Cannot withdraw 0");
        require(balances[msg.sender] >= amount, "Insufficient balance");
        require(block.timestamp >= unlockTime[msg.sender], "Still locked");

        totalStaked -= amount;
        balances[msg.sender] -= amount;

        stakingToken.safeTransfer(msg.sender, amount);

        emit Withdrawn(msg.sender, amount);
    }

    // @notice claim rewards
    function claimReward() public nonReentrant updateReward(msg.sender) {
        require(block.timestamp >= unlockTime[msg.sender], "Still locked");

        uint256 reward = rewards[msg.sender];

        if (reward > 0) {
            rewards[msg.sender] = 0;
            rewardToken.transfer(msg.sender, reward);

            emit RewardPaid(msg.sender, reward);
        }
    }

    // @notice withdraw all money and claim rewards
    function exit() external {
        withdraw(balances[msg.sender]);
        claimReward();
    }

    // @notice withdraw stake without rewards ignoring lock in case of emergency
    function emergencyWithdraw() external nonReentrant {
        uint256 amount = balances[msg.sender];
        require(amount > 0, "Nothing to withdraw");

        balances[msg.sender] = 0;
        totalStaked -= amount;
        rewards[msg.sender] = 0;

        stakingToken.safeTransfer(msg.sender, amount);

        emit EmergencyWithdrawn(msg.sender, amount);
    }
}
