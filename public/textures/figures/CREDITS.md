# Credits: figure detail normal maps

The 4 image files in this folder are photo-scan normal maps from Poly Haven, released under CC0 (public domain dedication):
https://polyhaven.com/license . No attribution is required; the credit is given anyway.

Each is a normal map in the OpenGL convention (`nor_gl`, JPEG, 1024 wide: 1024 x 1024 except `stretch_poplin` 1024 x 988 and `bi_stretch` 1024 x 1023). They give the near soldiers and the first-person gun and hands their fine surface bumps (BL-107),
drawn by the figure shader in `src/render/surface.ts` and loaded by `loadFigureDetail` in `src/render/world.ts`. The file names are Poly Haven's.
The sizes and sha256 values are those of the download manifest, and every file was checked against them.

The fifth figure file, `world/blue_metal_plate/blue_metal_plate_nor_gl_1k.jpg` (kinds metal and rail), is the world's own file (BL-105): there is one copy on disk, and it is listed in
the `CREDITS.md` of `public/textures/world/`, not here.

| File | Source page | Direct URL | Bytes | sha256 | Used for |
|---|---|---|---|---|---|
| `figures/stretch_poplin/stretch_poplin_nor_gl_1k.jpg` | https://polyhaven.com/a/stretch_poplin | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/stretch_poplin/stretch_poplin_nor_gl_1k.jpg | 582698 | `a94ae78f3e4726bc6ce7d4eee75dc6c54af270579ab26405a972814789fbe4cf` | kinds camo and fabric |
| `figures/bi_stretch/bi_stretch_nor_gl_1k.jpg` | https://polyhaven.com/a/bi_stretch | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bi_stretch/bi_stretch_nor_gl_1k.jpg | 640580 | `b282a065f0fc027e375c2cfe35a6344b18d9e7154f3f7b3604ab9c7fdf6e6b1a` | kind web |
| `figures/weathered_pvc_tank/weathered_pvc_tank_nor_gl_1k.jpg` | https://polyhaven.com/a/weathered_pvc_tank | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/weathered_pvc_tank/weathered_pvc_tank_nor_gl_1k.jpg | 487219 | `c851714fc6fc44cddea2e60e435f1fa71af2752100c07a76c46850b6e6c35154` | kind poly |
| `figures/fabric_leather_02/fabric_leather_02_nor_gl_1k.jpg` | https://polyhaven.com/a/fabric_leather_02 | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/fabric_leather_02/fabric_leather_02_nor_gl_1k.jpg | 170918 | `2652ece55bd2780be1e16fb5ebc4171b139da45bcf9839a161b9ae236534e471` | kind leather |

Total: 1881415 bytes.
