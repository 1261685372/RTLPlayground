# Hisource Hi-K0501WS

The board in [issue #25](https://github.com/coolsnowwolf/RTLPlayground/issues/25)
is marked `PCB-K0501W-V1.0 DIP-K0501WS-V1.0`. The attached SPI backup is
2 MiB. The board photo shows five RJ45 jacks and a populated SFP cage.

The test profile follows the related K0501W V2.0 layout. It maps the four
integrated copper ports to MAC4–7, the external RTL8221D to MAC3/SDS0, and
the SFP cage to MAC8/SDS1. The port order, SFP signal pins and LED modes
still require hardware validation on V1.0.

```sh
make CI=1 MACHINE=HISOURCE_HI_K0501WS_V1_0
```

Use a SPI programmer for initial installation and keep the full factory
backup for recovery.
