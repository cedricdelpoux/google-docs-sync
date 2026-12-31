const MAX_SIZE = 16384
const isSizeValid = (number) =>
  number && Number.isInteger(number) && number > 0 && number < MAX_SIZE

const getImageUrlParameters = (options) => {
  const {imagesOptions} = options

  if (!imagesOptions) return ""

  const {width, height, crop, format} = imagesOptions
  const params = []

  if (isSizeValid(width)) params.push(`w${width}`)
  if (isSizeValid(height)) params.push(`h${height}`)
  if (crop === true) params.push("c")
  if (format === "webp") params.push("rw")
  if (format === "jpeg") params.push("rj")

  return params.length ? `=${params.join("-")}` : ""
}

const stripGoogleImageSizeParams = (googleImageUrl) => {
  const sizeDelimiterIndex = googleImageUrl.lastIndexOf("=s")
  const lastSlashIndex = googleImageUrl.lastIndexOf("/")

  if (sizeDelimiterIndex > lastSlashIndex) {
    return googleImageUrl.slice(0, sizeDelimiterIndex)
  }

  return googleImageUrl
}

const getImageUrl = (urlWithParams, options) => {
  const [googleImageUrl, googleImageParams] = urlWithParams.split("?")
  const imageUrlParams = getImageUrlParameters(options)
  const cleanedGoogleImageUrl = imageUrlParams
    ? stripGoogleImageSizeParams(googleImageUrl)
    : googleImageUrl

  // URLs format: https://[HOST]/[PATH]/[IMAGE_ID][IMAGE_PARAMS]?key=[AUTHORIZATION_KEY]
  return `${cleanedGoogleImageUrl}${imageUrlParams}${
    googleImageParams ? `?${googleImageParams}` : ""
  }`
}

export {getImageUrl, getImageUrlParameters}
