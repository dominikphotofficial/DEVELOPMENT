// Plain text only, so nothing a visitor types can become markup in an email.

export function notification(data, reference) {
  return {
    subject: `New project idea ${reference} (${data.category})`,
    text: [
      `Reference: ${reference}`,
      `Name: ${data.name}`,
      `Email: ${data.email}`,
      `Language: ${data.language}`,
      `Title: ${data.title}`,
      '',
      'Open the "submissions" collection in the Firebase console to read the description.',
    ].join('\n'),
  };
}

// The confirmation repeats nothing the sender typed: the form cannot be used to send
// custom text to somebody else's address.
const CONFIRMATION = {
  en: ['We received your idea', 'Your idea has been received and will be reviewed individually. This does not mean the project has been accepted.', 'Reference', 'If you did not send this, reply to this message and it will be deleted.'],
  lt: ['Jūsų idėja gauta', 'Jūsų idėja gauta ir bus įvertinta atskirai. Tai nereiškia, kad projektas priimtas.', 'Numeris', 'Jei šios paraiškos nesiuntėte, atsakykite į šį laišką ir ji bus ištrinta.'],
  ru: ['Ваша идея получена', 'Ваша идея получена и будет рассмотрена отдельно. Это не означает, что проект принят.', 'Номер заявки', 'Если вы этого не отправляли, ответьте на письмо, и заявка будет удалена.'],
};

export function confirmation(language, reference) {
  const [subject, body, label, notYou] = CONFIRMATION[language] ?? CONFIRMATION.en;
  return {
    subject: `${subject} (${reference})`,
    text: `${body}\n\n${label}: ${reference}\n\n${notYou}\n\nAI Development\nhttps://dev.dominikphotofficial.lt`,
  };
}
