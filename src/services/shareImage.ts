import { toBlob } from 'html-to-image'

// Turns part of the page into a picture and opens the share sheet, or downloads it where files can't be shared
export async function shareImage (node: HTMLElement, fileName: string): Promise<void> {
  const blob = await toBlob(node, { cacheBust: true, backgroundColor: '#fff' })
  if (!blob) throw new Error('No image')
  // Title/text are left out on purpose: with them, "Copy" on mobile copies the text instead of the image
  const data: ShareData = { files: [new File([blob], fileName, { type: blob.type })] }
  if (navigator.canShare?.(data)) {
    // Closing the share sheet rejects, which isn't a failure
    await navigator.share(data).catch(() => {})
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = fileName
  link.click()
  URL.revokeObjectURL(link.href)
}
