# KeepLink KP-9000-4GHML

The 2M-PCB79-4GH-V1.1 has four 2.5 GbE RJ45 ports and 2 MiB of SPI flash.
The profile assigns panel ports 1–4 to the four integrated copper PHYs on
RTL8372 MACs 4–7. The LED routing comes from the factory dump. The Ethernet
MAC on the device label matches the bytes at offset `0x1FC000` in the
factory dump. The serial console uses 9600 8N1. [Board photos, boot log and factory dump](https://github.com/coolsnowwolf/RTLPlayground/issues/15)

```sh
make MACHINE=KEEPLINK_KP_9000_4GHML CI=1
```

The build produces a 512 KiB image for the first `0x80000` bytes of flash.
The SoC variant, port order, link negotiation and LEDs await hardware
validation.
