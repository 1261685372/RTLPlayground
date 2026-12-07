# RTL8238B PoE on keepLink KP-9000-9XHPML-X V3.1

Select `KEEPLINK_KP_9000_9XHPML_X_V3_1` for the version with two
RTL8238B controllers at I²C addresses 0x20 and 0x21. Check the PCB and
PSE controller before selecting the target. See the [upstream driver and hardware report](https://github.com/RTLPlayground/firmware/pull/265).

The default build embeds the 8,028-byte PSE image from the source tree.

```sh
make MACHINE=KEEPLINK_KP_9000_9XHPML_X_V3_1 CI=1
```

The image was extracted from a keepLink KP-9000-4GHML factory flash backup.
Its SHA-256 is `401d91bd543feb573ef9ecb99644c456c6f382cecbfcc346ffe89ea4f0d5676b`,
which matches the [hash reported upstream](https://github.com/RTLPlayground/firmware/pull/265#issuecomment-5654883414).
The switch uploads the image to the PSE controller at boot. To supply an image
from another matching factory backup, use the extractor and set
`PSE_IMAGE=tools/poe/pse_image.bin` at build time.

The dashboard's PoE column shows the current supply state and approximate
watts per port. The console accepts `poe port 1 off` and `poe port 1 on`
for any of the eight copper ports. Use Save to Flash in the Web interface
to persist per-port settings. At boot the controller enables automatic PD
detection, then the startup configuration applies saved overrides.
For debugging, `PSE_IMAGE=` builds an image that reports PoE status as unavailable.
