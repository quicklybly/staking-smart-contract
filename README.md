[![Review Assignment Due Date](https://classroom.github.com/assets/deadline-readme-button-22041afd0340ce965d47ae6ef1cefeee28c7c493a6346c4f15d667ab976d596c.svg)](https://classroom.github.com/a/qwG8gdPe)

Run kurtosis:

```shell
 kurtosis run github.com/ethpandaops/ethereum-package@5.0.0 --args-file network_params.yaml
```

Get RPC port:

```shell
docker ps --filter "name=el-1" --format "{{.Names}}: {{.Ports}}"   
```

URL for blockscout: http://127.0.0.1:3000/

Run command:  `pnpm hardhat run scripts/test-network.ts --network kurtosis`
