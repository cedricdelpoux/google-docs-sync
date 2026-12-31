import {afterEach, beforeEach, expect, test, vi} from "vitest"

import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {setTimeout as delay} from "node:timers/promises"

import {GoogleDocument} from "google-docs-to-markdown"
import sharp from "sharp"

import {downloadImage} from "../lib/download-image.js"
import {createStore} from "../lib/store.js"
import {writeDocuments} from "../lib/write-documents.js"

vi.mock("../lib/download-image.js", () => ({downloadImage: vi.fn()}))

const IMAGE_ID = "kix.abc123"
const IMAGE_URL =
  "https://docs.google.com/docs-images-rt/AIpPl2Dabc123=s2048?key=Ab12Cd"

const createDocument = (url = IMAGE_URL) => ({
  title: "Home",
  documentStyle: {},
  inlineObjects: {
    [IMAGE_ID]: {
      objectId: IMAGE_ID,
      inlineObjectProperties: {
        embeddedObject: {
          title: "Alt text",
          imageProperties: {contentUri: url},
        },
      },
    },
  },
  body: {
    content: [
      {
        paragraph: {
          elements: [{inlineObjectElement: {inlineObjectId: IMAGE_ID}}],
          paragraphStyle: {namedStyleType: "NORMAL_TEXT"},
        },
      },
    ],
  },
})

const createGoogleDocument = (document = createDocument()) =>
  new GoogleDocument(document, {
    frontmatter: {id: "1Tn1dCbIc", name: "Home", slug: "/home"},
  })

const logger = {warn: vi.fn()}

let dir
let outputDir
let store

const write = async ({
  googleDocument = createGoogleDocument(),
  isStored,
  options,
}) =>
  writeDocuments({
    documents: [{googleDocument, isStored}],
    options: {outputDir, extension: "md", ...options},
    logger,
    store,
    refetchDocument: vi.fn(),
  })

beforeEach(async () => {
  vi.clearAllMocks()

  dir = await mkdtemp(join(tmpdir(), "google-docs-"))
  outputDir = join(dir, "content")
  store = createStore({dir: join(dir, ".google-docs")})

  downloadImage.mockImplementation(async ({directory, name}) => {
    await mkdir(directory, {recursive: true})
    await writeFile(join(directory, `${name}.png`), "image")

    return `${name}.png`
  })
})

afterEach(async () => {
  await rm(dir, {recursive: true, force: true})
})

test("downloads an image to the store and copies it next to the document", async () => {
  const {documents, imagesCount, downloadedImagesCount} = await write({
    isStored: false,
  })

  expect(downloadImage).toHaveBeenCalledTimes(1)
  expect(downloadImage.mock.calls[0][0].url).toBe(IMAGE_URL)
  expect(downloadedImagesCount).toBe(1)
  expect(imagesCount).toBe(1)

  expect(await readdir(store.imagesDirectory("1Tn1dCbIc"))).toEqual([
    `${IMAGE_ID}.png`,
  ])
  expect(await readdir(join(outputDir, "images", "home"))).toEqual([
    "alt-text.png",
  ])

  expect(documents[0].markdown).toContain("images/home/alt-text.png")
  expect(documents[0].markdown).not.toContain(IMAGE_URL)
})

test("downloads an image whatever the format of its URL", async () => {
  const url =
    "https://lh7-rt.googleusercontent.com/docsz/AD_4nXabc123?key=Ab12Cd"

  const {documents} = await write({
    googleDocument: createGoogleDocument(createDocument(url)),
    isStored: false,
  })

  expect(downloadImage.mock.calls[0][0].url).toBe(url)
  expect(documents[0].markdown).toContain("images/home/alt-text.png")
})

test("numbers the untitled images in the order of the document", async () => {
  const document = createDocument()
  const image = (id) => ({
    inlineObjectProperties: {
      embeddedObject: {
        imageProperties: {
          contentUri: `https://docs.google.com/docs-images-rt/${id}?key=Ab12Cd`,
        },
      },
    },
  })

  document.inlineObjects = {
    "kix.second": image("second"),
    "kix.first": image("first"),
  }
  document.body.content[0].paragraph.elements = [
    {inlineObjectElement: {inlineObjectId: "kix.first"}},
    {inlineObjectElement: {inlineObjectId: "kix.second"}},
  ]

  const {documents} = await write({
    googleDocument: createGoogleDocument(document),
    isStored: false,
  })

  expect(documents[0].markdown.indexOf("images/home/home-1.png")).toBeLessThan(
    documents[0].markdown.indexOf("images/home/home-2.png")
  )
  expect(downloadImage.mock.calls.map(([{name}]) => name)).toEqual([
    "kix.first",
    "kix.second",
  ])
})

test("downloads an image at the size of the options", async () => {
  await write({isStored: false, options: {imagesOptions: {width: 800}}})

  expect(downloadImage).toHaveBeenCalledTimes(1)
  expect(downloadImage.mock.calls[0][0].url).toBe(
    "https://docs.google.com/docs-images-rt/AIpPl2Dabc123=w800?key=Ab12Cd"
  )
})

const createPng = ({channels = 3, alpha = 1, palette, grayscale} = {}) => {
  const image = sharp({
    create: {
      width: 2,
      height: 2,
      channels,
      background: {r: 200, g: 100, b: 50, alpha},
    },
  })

  return (grayscale ? image.toColourspace("b-w") : image)
    .png({palette})
    .toBuffer()
}

const createAnimatedPng = async () => {
  const png = await createPng()
  const idat = png.indexOf("IDAT") - 4

  return Buffer.concat([
    png.subarray(0, idat),
    Buffer.from("\0\0\0\bacTL\0\0\0\x02\0\0\0\0\0\0\0\0", "latin1"),
    png.subarray(idat),
  ])
}

const downloadContent = (content) =>
  downloadImage.mockImplementation(async ({url, directory, name}) => {
    const fileName = `${name}.${/[=-]rj/.test(url) ? "jpg" : "png"}`

    await mkdir(directory, {recursive: true})
    await writeFile(join(directory, fileName), content)

    return fileName
  })

test.each([
  {image: "an opaque PNG", create: () => createPng(), isConverted: true},
  {
    image: "a PNG with an unused alpha channel",
    create: () => createPng({channels: 4}),
    isConverted: true,
  },
  {
    image: "an opaque grayscale PNG",
    create: () => createPng({grayscale: true}),
    isConverted: true,
  },
  {
    image: "an opaque palette PNG",
    create: () => createPng({palette: true}),
    isConverted: true,
  },
  {
    image: "a transparent PNG",
    create: () => createPng({channels: 4, alpha: 0.5}),
    isConverted: false,
  },
  {
    image: "a transparent palette PNG",
    create: () => createPng({channels: 4, alpha: 0, palette: true}),
    isConverted: false,
  },
  {image: "an animated PNG", create: createAnimatedPng, isConverted: false},
  {
    image: "a GIF",
    create: () => Buffer.from("GIF89a"),
    isConverted: false,
  },
])(
  "asks for $image as JPEG only if nothing is lost",
  async ({create, isConverted}) => {
    downloadContent(await create())

    await write({
      isStored: false,
      options: {imagesOptions: {width: 1600, format: "jpeg"}},
    })

    expect(downloadImage.mock.calls.map(([{url}]) => url)).toEqual(
      ["=w1600", ...(isConverted ? ["=w1600-rj"] : [])].map((parameters) =>
        IMAGE_URL.replace("=s2048", parameters)
      )
    )
    expect(await readdir(store.imagesDirectory("1Tn1dCbIc"))).toEqual([
      `${IMAGE_ID}.${isConverted ? "jpg" : "png"}`,
    ])
  }
)

test("converts a PNG with an unused alpha channel already in the store", async () => {
  const directory = store.imagesDirectory("1Tn1dCbIc")
  const png = await createPng({channels: 4})

  await mkdir(directory, {recursive: true})
  await writeFile(join(directory, `${IMAGE_ID}.png`), png)
  downloadContent(png)

  await write({isStored: false, options: {imagesOptions: {format: "jpeg"}}})

  expect(downloadImage).toHaveBeenCalledTimes(1)
  expect(downloadImage.mock.calls[0][0].url).toContain("=rj")
  expect(await readdir(directory)).toEqual([`${IMAGE_ID}.jpg`])
})

test("keeps every PNG and warns once when sharp is missing", async () => {
  downloadContent(await createPng())
  vi.doMock("sharp", () => {
    throw new Error("not installed")
  })

  try {
    await write({isStored: false, options: {imagesOptions: {format: "jpeg"}}})
  } finally {
    vi.doUnmock("sharp")
  }

  expect(downloadImage).toHaveBeenCalledTimes(1)
  expect(downloadImage.mock.calls[0][0].url).toBe(IMAGE_URL)
  expect(logger.warn).toHaveBeenCalledTimes(1)
  expect(logger.warn).toHaveBeenCalledWith(
    expect.stringContaining("npm install sharp")
  )
})

test("keeps the PNG when its JPEG fails, and asks for it again", async () => {
  let isFailing = true

  downloadImage.mockImplementation(async ({url, directory, name}) => {
    const isJpeg = url.includes("=rj")

    if (isJpeg && isFailing) throw new Error("429 Too Many Requests")

    const fileName = `${name}.${isJpeg ? "jpg" : "png"}`

    await mkdir(directory, {recursive: true})
    await writeFile(join(directory, fileName), await createPng())

    return fileName
  })

  const options = {imagesOptions: {format: "jpeg"}}
  const first = await write({isStored: false, options})

  expect(first.documents[0].markdown).toContain("images/home/alt-text.png")
  expect(logger.warn).toHaveBeenCalledWith(
    "429 Too Many Requests, keeping the PNG"
  )

  isFailing = false
  downloadImage.mockClear()

  const second = await write({isStored: false, options})

  expect(downloadImage).toHaveBeenCalledTimes(1)
  expect(second.documents[0].markdown).toContain("images/home/alt-text.jpg")
  expect(await readdir(store.imagesDirectory("1Tn1dCbIc"))).toEqual([
    `${IMAGE_ID}.jpg`,
  ])
})

test("downloads an image at its original size when it cannot be resized", async () => {
  downloadImage.mockRejectedValueOnce(
    Object.assign(new Error("400 Bad Request"), {status: 400})
  )

  const {documents} = await write({
    isStored: false,
    options: {imagesOptions: {width: 800}},
  })

  expect(downloadImage.mock.calls.map(([{url}]) => url)).toEqual([
    "https://docs.google.com/docs-images-rt/AIpPl2Dabc123=w800?key=Ab12Cd",
    IMAGE_URL,
  ])
  expect(logger.warn).toHaveBeenCalledWith(
    expect.stringContaining("original size")
  )
  expect(documents[0].markdown).toContain("images/home/alt-text.png")
})

test("does not fall back to the original size on another error", async () => {
  downloadImage.mockRejectedValueOnce(
    Object.assign(new Error("404 Not Found"), {status: 404})
  )

  await write({isStored: false, options: {imagesOptions: {width: 800}}})

  expect(downloadImage).toHaveBeenCalledTimes(1)
  expect(logger.warn).toHaveBeenCalledWith(
    expect.not.stringContaining("original size")
  )
})

test("does not download an image the store already holds", async () => {
  await write({isStored: false})
  downloadImage.mockClear()

  const {imagesCount, downloadedImagesCount} = await write({isStored: true})

  expect(downloadImage).not.toHaveBeenCalled()
  expect(downloadedImagesCount).toBe(0)
  expect(imagesCount).toBe(1)
  expect(
    await readFile(join(outputDir, "images", "home", "alt-text.png"), "utf8")
  ).toBe("image")
})

test("puts back an image deleted from the output directory", async () => {
  await write({isStored: false})
  await rm(join(outputDir, "images"), {recursive: true})
  downloadImage.mockClear()

  await write({isStored: true})

  expect(downloadImage).not.toHaveBeenCalled()
  expect(await readdir(join(outputDir, "images", "home"))).toEqual([
    "alt-text.png",
  ])
})

test("fetches a stored document again for an image the store lost", async () => {
  const freshUrl =
    "https://docs.google.com/docs-images-rt/AIpPl2Dfresh456=s2048?key=Ef34Gh"
  const refetchDocument = vi.fn().mockResolvedValue(createDocument(freshUrl))

  await writeDocuments({
    documents: [{googleDocument: createGoogleDocument(), isStored: true}],
    options: {outputDir, extension: "md"},
    logger,
    store,
    refetchDocument,
  })

  expect(refetchDocument).toHaveBeenCalledWith("1Tn1dCbIc")
  expect(downloadImage.mock.calls[0][0].url).toBe(freshUrl)
})

test("fetches a document again when its image URLs expired", async () => {
  const freshUrl =
    "https://docs.google.com/docs-images-rt/AIpPl2Dfresh456=s2048?key=Ef34Gh"
  const refetchDocument = vi.fn().mockResolvedValue(createDocument(freshUrl))

  downloadImage.mockRejectedValueOnce(
    Object.assign(new Error("403 Forbidden"), {status: 403})
  )

  const {documents} = await writeDocuments({
    documents: [{googleDocument: createGoogleDocument(), isStored: false}],
    options: {outputDir, extension: "md"},
    logger,
    store,
    refetchDocument,
  })

  expect(refetchDocument).toHaveBeenCalledWith("1Tn1dCbIc")
  expect(downloadImage.mock.calls.map(([{url}]) => url)).toEqual([
    IMAGE_URL,
    freshUrl,
  ])
  expect(documents[0].markdown).toContain("images/home/alt-text.png")
})

test("downloads the images of several documents at once", async () => {
  let runningCount = 0
  let maxRunningCount = 0

  downloadImage.mockImplementation(async ({directory, name}) => {
    runningCount++
    maxRunningCount = Math.max(maxRunningCount, runningCount)
    await delay(5)
    runningCount--
    await mkdir(directory, {recursive: true})
    await writeFile(join(directory, `${name}.png`), "image")

    return `${name}.png`
  })

  const googleDocuments = ["a", "b", "c"].map((id) => ({
    googleDocument: new GoogleDocument(createDocument(), {
      frontmatter: {id, name: id, slug: `/${id}`},
    }),
    isStored: false,
  }))

  const {documents, imagesCount} = await writeDocuments({
    documents: googleDocuments,
    options: {outputDir, extension: "md"},
    logger,
    store,
    refetchDocument: vi.fn(),
  })

  expect(maxRunningCount).toBe(3)
  expect(imagesCount).toBe(3)
  expect(documents.map(({filePath}) => filePath)).toEqual(
    ["a.md", "b.md", "c.md"].map((file) => join(outputDir, file))
  )
})

test("forgets an image the document does not reference anymore", async () => {
  await write({isStored: false})

  const replaced = createDocument()
  replaced.inlineObjects["kix.def456"] = replaced.inlineObjects[IMAGE_ID]
  delete replaced.inlineObjects[IMAGE_ID]
  replaced.body.content[0].paragraph.elements[0].inlineObjectElement.inlineObjectId =
    "kix.def456"

  await write({
    googleDocument: createGoogleDocument(replaced),
    isStored: false,
  })

  expect(await readdir(store.imagesDirectory("1Tn1dCbIc"))).toEqual([
    "kix.def456.png",
  ])
})

test("keeps an image the document could not download this time", async () => {
  await write({isStored: false})
  downloadImage.mockRejectedValue(new Error("Unable to download"))

  const other = createDocument(
    "https://docs.google.com/docs-images-rt/AIpPl2Dother=s2048?key=Ij56Kl"
  )
  other.inlineObjects["kix.def456"] = other.inlineObjects[IMAGE_ID]
  delete other.inlineObjects[IMAGE_ID]
  other.body.content[0].paragraph.elements[0].inlineObjectElement.inlineObjectId =
    "kix.def456"

  await write({googleDocument: createGoogleDocument(other), isStored: false})

  expect(await readdir(store.imagesDirectory("1Tn1dCbIc"))).toEqual([
    `${IMAGE_ID}.png`,
  ])
})

test("keeps the markdown usable when an image cannot be downloaded", async () => {
  downloadImage.mockRejectedValue(new Error("Unable to download"))

  const {documents, imagesCount} = await write({isStored: false})

  expect(imagesCount).toBe(0)
  expect(logger.warn).toHaveBeenCalled()
  expect(documents[0].markdown).toContain(IMAGE_URL)
})

test("writes a document without images and downloads nothing", async () => {
  const {documents, imagesCount, downloadedImagesCount} = await write({
    googleDocument: createGoogleDocument({
      ...createDocument(),
      inlineObjects: {},
      body: {content: []},
    }),
    isStored: false,
  })

  expect(downloadImage).not.toHaveBeenCalled()
  expect(imagesCount).toBe(0)
  expect(downloadedImagesCount).toBe(0)
  expect(documents).toHaveLength(1)
})

test("downloads an image from its old URL when the fresh document no longer holds it", async () => {
  const refetchDocument = vi.fn().mockResolvedValue({
    ...createDocument(),
    inlineObjects: {},
    body: {content: []},
  })

  await writeDocuments({
    documents: [{googleDocument: createGoogleDocument(), isStored: true}],
    options: {outputDir, extension: "md"},
    logger,
    store,
    refetchDocument,
  })

  expect(downloadImage.mock.calls[0][0].url).toBe(IMAGE_URL)
})

test("names an untitled image after the image alone when the document has no name", async () => {
  const document = createDocument()
  delete document.inlineObjects[IMAGE_ID].inlineObjectProperties.embeddedObject
    .title

  await write({
    googleDocument: new GoogleDocument(document, {
      frontmatter: {id: "1Tn1dCbIc", name: "", slug: "/home"},
    }),
    isStored: false,
  })

  expect(await readdir(join(outputDir, "images", "home"))).toEqual([
    "image-1.png",
  ])
})

test("warns about an image that cannot be copied and keeps its URL", async () => {
  await mkdir(outputDir, {recursive: true})
  await writeFile(join(outputDir, "images"), "not a directory")

  const {documents} = await write({isStored: false})

  expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("ENOTDIR"))
  expect(documents[0].markdown).toContain(IMAGE_URL)
})

test("fails when a document cannot be read to check whether it changed", async () => {
  await mkdir(join(outputDir, "home.md"), {recursive: true})

  await expect(write({isStored: false})).rejects.toThrow("EISDIR")
})
