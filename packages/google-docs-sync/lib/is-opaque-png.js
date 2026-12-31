import {readFile} from "node:fs/promises"

// libvips only reads the first frame of an animated PNG, without saying so
const isAnimated = (content) =>
  content.subarray(0, content.indexOf("IDAT")).includes("acTL")

const isOpaquePng = async (filePath, sharp) => {
  const content = await readFile(filePath)

  if (isAnimated(content)) return false

  try {
    const image = sharp(content)
    const {format} = await image.metadata()

    return format === "png" && (await image.stats()).isOpaque
  } catch {
    // An unreadable image is left as it is
    return false
  }
}

// sharp is an optional peer dependency
const loadPngCheck = async (logger) => {
  try {
    const {default: sharp} = await import("sharp")

    return (filePath) => isOpaquePng(filePath, sharp)
  } catch (e) {
    logger.warn(
      `The "jpeg" format needs sharp, keeping the PNG images: install it with "npm install sharp" (${e.message})`
    )

    return async () => false
  }
}

export {isOpaquePng, loadPngCheck}
