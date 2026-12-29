export const LISTING_MEDIA_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
])
export const MAX_LISTING_PHOTOS = 10
export const MAX_LISTING_VIDEOS = 2
export const MAX_LISTING_MEDIA_FILES = MAX_LISTING_PHOTOS + MAX_LISTING_VIDEOS
export const MAX_LISTING_MEDIA_FILE_SIZE = 50 * 1024 * 1024

export function getListingMediaValidationError(files: File[]): string | null {
  const invalidFile = files.find((file) => (
    !LISTING_MEDIA_TYPES.has(file.type) || file.size > MAX_LISTING_MEDIA_FILE_SIZE
  ))
  if (invalidFile) return `${invalidFile.name} is unsupported or exceeds 50 MB.`

  const photoCount = files.filter((file) => file.type.startsWith('image/')).length
  if (photoCount > MAX_LISTING_PHOTOS) return `Choose no more than ${MAX_LISTING_PHOTOS} photos.`

  const videoCount = files.filter((file) => file.type.startsWith('video/')).length
  if (videoCount > MAX_LISTING_VIDEOS) return `Choose no more than ${MAX_LISTING_VIDEOS} videos.`

  return null
}
