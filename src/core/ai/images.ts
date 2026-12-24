// Pictures in the coach chat: a screenshot or photo the rider sends with a message (a coach's plan, a workout on a
// whiteboard, a race's page). Always JPEG, made small on the rider's device (renderer ai/chat-photos.ts), so what goes
// to an AI provider is the picture and none of the file's own details (where and when it was taken).

export interface AiImage {
  type: 'image/jpeg'
  /** Base64, with no `data:` in front. */
  data: string
}

/** The most pictures one message may have. */
export const MAX_IMAGES = 4
/** Longest side, px: words in a phone's screenshot stay readable, and every provider takes it. */
export const IMAGE_SIDE = 2000
/** The most characters of base64 one picture may be (about 450 KB). */
export const MAX_IMAGE_CHARS = 600_000
/** And all of a request's together, under the `ai` function's limit on a whole request (MAX_BODY). */
export const MAX_IMAGES_CHARS = 2_400_000

export const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
