// "Your resume has been uploaded properly": a pop-up that only reports an upload, which I asked to have answered
// Yes/OK (2027-01-01). One that reports a failure, or asks for anything more (replace, autofill, submit, agree), is mine.
export const UPLOADED = /^(?=.*\b(resume|cv|file|document|transcript|references)\b)(?=.*\b(uploaded|attached|added)\b)/is;
export const ASKS_MORE = /\b(not|no|never|fail\w*|error|unable|\w+n['’]t|replace|overwrite|delete|remove|submit\w*|apply|send|agree|accept|consent|terms|auto-?\s?fill|pre-?\s?fill|parse|again|another|instead)\b/i;
export const isUploadNotice = (text: string) => text.length <= 300 && UPLOADED.test(text) && !ASKS_MORE.test(text);
