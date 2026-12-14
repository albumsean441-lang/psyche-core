/** Remove IM routing, quoted/background text and host reminders before indexing a speaker's own words. */
export function stripInjectedTransportTags(text        )         {
  return text
    .replace(/<dsh_im_source\b[^>]*\/>/gi, '')
    .replace(/<(dsh_im_source|dsh_im_context|dsh_im_reply_to|system-reminder)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Keep the raw session and its provenance intact. Only the extraction/summary input is filtered. */
export function memoryDialogueText(raw        )         {
  let text = stripInjectedTransportTags(raw)
    .replace(/<(cue|state-shift)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/^\s*\[model changed:[^\]\n]*\]\s*$/gim, '');
  if (/<dsh_im_source\b/i.test(raw)) {
    text = text
      .replace(/<@!?[a-z0-9_-]+>/gi, '')
      .replace(/^\s*\[引用消息\][^\n]*(?:\n|$)/gm, '')
      .replace(/\[(?:附件:image[^\]\n]*|图片(?:未载入|未附)?|图\d+)\]/g, '');
  }
  return text.trim();
}


//# sourceURL=packages\protocol\src\transport-text.ts