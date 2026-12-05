# UGREEN CM754

The CM754-35049 A1 has eight 2.5 GbE RJ45 ports and one 10 GbE SFP+ port.
The profile uses the RTL8373N with an RTL8224N on SDS0 and the SFP+ cage on
SDS1. The LED routing comes from the eight-copper-port table in the U2
factory image. The profile uses sequential front-panel numbering, GPIO38
for SFP+ module presence and GPIO39/40 for I²C. Port numbering, LED behavior
and the SFP+ wiring await hardware validation.

The 2 MiB U2 factory dump has CRC32 `A6363D65`. The backup notes identify
U2 as the flash selected in the Standard switch position. The build produces
a 512 KiB image for offset zero in U2. Use the Standard position when reading
or programming U2 with a clip, and keep the complete factory image for
recovery. [Board photos and U2 backup](https://github.com/coolsnowwolf/RTLPlayground/issues/10)

```sh
make MACHINE=UGREEN_CM754 CI=1
```
