# ZX-SWTG015AS

The PCB-SWTG115AS-V1.0-11639 has five 2.5 GbE copper ports and one 10 GbE
SFP+ cage. This target shares the DX-1006N hardware profile, including its
SDS0 RTL8221B initialization and SDS1 module detection. The reporter
tested the DX-1006N image on this PCB, and the two LED sets in the factory
dump match the DX-1006N initialization. [Board photos, factory backup and test report](https://github.com/coolsnowwolf/RTLPlayground/issues/11)

```sh
make MACHINE=ZX_SWTG015AS CI=1
```

The 512 KiB image requires a larger flash chip than the factory 256 KiB
ZD25WD20J. The switch reported in the issue uses a 16 MiB replacement.
The SFP+ link speed shown by the switch describes the switch-to-module
link. A multi-rate copper module can independently negotiate its RJ45
link at a lower speed.
