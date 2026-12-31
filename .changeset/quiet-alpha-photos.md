---
"google-docs-sync": patch
---

With `imagesOptions.format: "jpeg"`, the PNG images whose alpha channel is fully opaque are now downloaded as JPEG too, as well as opaque grayscale and palette ones. The images already in the cache are converted on the next sync. This conversion now needs `sharp`, an optional peer dependency: run `npm install sharp` if your project does not have it, otherwise the PNG images are kept.
