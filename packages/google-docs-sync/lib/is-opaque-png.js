import {readFile} from "node:fs/promises"

const SIGNATURE = "89504e470d0a1a0a"
const COLOR_TYPE_OFFSET = 25
const TRUECOLOR = 2

const isOpaquePng = async (filePath) => {
  const content = await readFile(filePath)
  const header = content.subarray(0, content.indexOf("IDAT"))

  return (
    content.subarray(0, 8).toString("hex") === SIGNATURE &&
    content[COLOR_TYPE_OFFSET] === TRUECOLOR &&
    !header.includes("tRNS")
  )
}

export {isOpaquePng}
