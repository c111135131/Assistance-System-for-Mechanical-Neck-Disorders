export function notice(error:unknown,fallback='請確認本機伺服器連線後再試一次。'){
 const msg=error instanceof Error?error.message:String(error??'');
 if(/[\u3400-\u9fff]/.test(msg)&&!/[{}\n]|traceback|exception|error:|http[s]?:|\bAPI\b/i.test(msg)&&msg.length<170)return msg;
 if(error instanceof Error&&error.name==='NotAllowedError')return '無法使用鏡頭，請在瀏覽器允許相機權限後再試。';
 return fallback;
}
