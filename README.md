# Staking Contract

ERC-20 staking contract with time-locked rewards, deployed on a Kurtosis-based Ethereum devnet.

Users stake **ITMO** tokens and earn **BLY** rewards proportionally to their share of the total stake.
To discourage short-term farming and sybil attacks, both staked tokens and accumulated rewards are
locked for a fixed duration after each stake.

---

## Contracts

| Contract       | Symbol | Role                         |
|----------------|--------|------------------------------|
| `StakingToken` | ITMO   | Token that users stake       |
| `RewardToken`  | BLY    | Token distributed as rewards |
| `Staking`      | —      | Core staking logic           |

Both tokens are standard OpenZeppelin `ERC20` with a fixed initial supply minted to the deployer.

---

## Rewards Math

The contract uses the [Synthetix](https://youtu.be/6ZO5aYg1GI8) staking rewards algorithm.

It is **O(1)** per user action — no iteration over stakers.

### State variables

- `totalStaked` — sum of all staked tokens
- `rewardRate = rewardAmount / rewardsDuration` — reward tokens emitted per second
- `rewardPerTokenStored` — global accumulator: how many reward tokens a single staked token
  would have accumulated since contract start
- `userRewardPerTokenPaid[user]` — snapshot of `rewardPerTokenStored` at the user's last interaction
- `rewards[user]` — rewards already credited but not yet claimed

### Formulas

**Per-token accumulator.** Between two updates the accumulator grows linearly:

```
rewardPerToken() = rewardPerTokenStored
                 + (lastTimeRewardApplicable() - lastUpdateTime) * rewardRate * 1e18
                   / totalStaked
```

Multiplication by `1e18` keeps precision for integer math.

`lastTimeRewardApplicable()` is `min(block.timestamp, periodFinish)` — rewards stop accumulating
after the distribution period ends.

If `totalStaked == 0`, the accumulator is frozen (no one is earning), so inflation is paused.

**User earnings.** For a user's current balance, earnings are:

```
earned(user) = balances[user] * (rewardPerToken() - userRewardPerTokenPaid[user]) / 1e18
             + rewards[user]
```

**Update flow.** The `updateReward(user)` modifier runs before any state-changing action
(`stake`, `withdraw`, `claimReward`):

1. `rewardPerTokenStored = rewardPerToken()`
2. `lastUpdateTime = lastTimeRewardApplicable()`
3. `rewards[user] = earned(user)`
4. `userRewardPerTokenPaid[user] = rewardPerTokenStored`

This preserves the user's past earnings regardless of subsequent changes to `totalStaked`.

### Example

Given `rewardAmount = 300_000` BLY and `rewardsDuration = 7 days`:

- `rewardRate ≈ 0.496` BLY/second
- If Alice stakes 1000 ITMO when `totalStaked = 1000`, she earns the full rate for the time
  she is alone.
- If Bob then stakes 3000 ITMO, Alice's share drops to `1000 / 4000 = 25%`.
  Her previously accumulated rewards remain intact, only the *rate of accrual* changes.

---

## Lock Mechanism

Every call to `stake(amount)` sets:

```
unlockTime[user] = block.timestamp + lockDuration
```

Until that timestamp, the user **cannot**:

- `withdraw` their stake
- `claimReward` to collect rewards
- `exit` (combined withdraw + claim)

The only escape hatch is `emergencyWithdraw()`, which returns the staked principal but
**forfeits all accumulated rewards** (forfeited rewards stay in the contract).

Re-staking while already staked **extends** the lock — the new `unlockTime` is computed
from the current `block.timestamp`, not added to the old one.

---

## Setup

### Run Kurtosis

```shell
kurtosis run github.com/ethpandaops/ethereum-package@5.0.0 --args-file network_params.yaml

# get RPC port and put it to KURTOSIS_RPC_URL variable in contract/.env
docker ps --filter "name=el-1" --format "{{.Names}}: {{.Ports}}"   
```

URL for blockscout: http://127.0.0.1:3000

### Install dependencies

```bash
cd contract
pnpm install
```

---

## Usage

### Compile

```bash
pnpm hardhat compile
```

### Run tests

```bash
pnpm hardhat test
```

### Deploy

**Kurtosis devnet:**

```bash
pnpm hardhat run scripts/check-network.ts --network kurtosis
pnpm hardhat run scripts/deploy.ts --network kurtosis
```

Deployment addresses and parameters are saved to `deployments/<network>.json`.

### Run demo scenario

Reproduces the full lifecycle: stake → lock → emergency withdraw vs honest claim → withdraw.

```bash
pnpm hardhat run scripts/demo.ts --network kurtosis
```

Takes ~2.5 minutes with `KURTOSIS_LOCK_DURATION=120`.

---

Demo Scenario Output available in [demo.txt](docs/demo.txt)

---

## Contract API

### Write

- `stake(uint256 amount)` — stake ITMO, starts/extends lock
- `withdraw(uint256 amount)` — withdraw part of staked tokens (requires unlock)
- `claimReward()` — claim accumulated BLY (requires unlock)
- `exit()` — withdraw everything + claim (requires unlock)
- `emergencyWithdraw()` — withdraw all ITMO, **forfeits rewards** (no lock check)
- `start()` — owner only, activates the rewards distribution period

### Read

- `earned(address user) → uint256` — pending rewards for user
- `balances(address user) → uint256` — staked amount
- `unlockTime(address user) → uint256` — timestamp when user's lock expires
- `timeUntilUnlock(address user) → uint256` — seconds left until unlock
- `totalStaked() → uint256` — sum of all stakes
- `rewardRate() → uint256` — BLY emitted per second
- `rewardPerToken() → uint256` — current global accumulator
- `periodFinish() → uint256` — end of distribution period
- `isStarted() → bool` — whether the distribution period has been started

### Events

- `Staked(address user, uint256 amount, uint256 unlockAt)`
- `Withdrawn(address user, uint256 amount)`
- `RewardPaid(address user, uint256 reward)`
- `EmergencyWithdrawn(address user, uint256 amount, uint256 forfeitedRewards)`
- `Started(uint256 periodFinish)`
