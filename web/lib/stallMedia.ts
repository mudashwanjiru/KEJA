import { supabase } from '@/lib/supabase'
import {
  getListingMediaValidationError,
  LISTING_MEDIA_TYPES,
  MAX_LISTING_MEDIA_FILES,
  MAX_LISTING_MEDIA_FILE_SIZE,
} from '@/lib/listingMedia'

export const STALL_MEDIA_TYPES = LISTING_MEDIA_TYPES
export const MAX_STALL_MEDIA_FILES = MAX_LISTING_MEDIA_FILES
export const MAX_STALL_MEDIA_FILE_SIZE = MAX_LISTING_MEDIA_FILE_SIZE
const STALL_MEDIA_BUCKET = 'commercial-stall-media'

export function getStallMediaValidationError(files: File[]): string | null {
  return getListingMediaValidationError(files)
}

export async function uploadStallMedia(
  ownerId: string,
  stallId: string,
  files: File[],
): Promise<void> {
  if (files.length === 0) return

  const media = files.map((file, position) => {
    const extension = file.name.split('.').pop()?.toLowerCase() || 'bin'
    return {
      stall_id: stallId,
      owner_id: ownerId,
      storage_path: `${ownerId}/${stallId}/${crypto.randomUUID()}.${extension}`,
      media_type: file.type.startsWith('video/') ? 'video' : 'image',
      mime_type: file.type,
      position,
    }
  })

  const { error: metadataError } = await supabase.from('stall_media').insert(media)
  if (metadataError) throw metadataError

  const uploadedPaths: string[] = []
  try {
    for (const [index, item] of media.entries()) {
      const { error } = await supabase.storage
        .from(STALL_MEDIA_BUCKET)
        .upload(item.storage_path, files[index], {
          contentType: files[index].type,
          upsert: false,
        })
      if (error) throw error
      uploadedPaths.push(item.storage_path)
    }
  } catch (error) {
    if (uploadedPaths.length > 0) {
      const { error: cleanupError } = await supabase.storage
        .from(STALL_MEDIA_BUCKET)
        .remove(uploadedPaths)
      if (cleanupError) console.error('Could not clean up uploaded stall media:', cleanupError.message)
    }
    const { error: metadataCleanupError } = await supabase.from('stall_media')
      .delete()
      .in('storage_path', media.map((item) => item.storage_path))
    if (metadataCleanupError) {
      console.error('Could not clean up stall media records:', metadataCleanupError.message)
    }
    throw error
  }
}
