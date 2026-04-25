// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.10;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

// @title quicklybly token
// @notice Fixed supply ERC-20. Entire supply minted to deployer
// @author quicklybly
contract RewardToken is ERC20 {
    constructor(uint256 initialSupply) ERC20("quicklybly token", "BLY") {
        _mint(msg.sender, initialSupply);
    }
}
