import {useRef,useState} from 'react';

export function useConfirm(){
 const dialog=useRef<HTMLDialogElement>(null);
 const [message,setMessage]=useState('');
 function confirm(text:string){
   const el=dialog.current;
   if(!el||el.open)return Promise.resolve(false);
   setMessage(text);
   el.returnValue='';
   el.showModal();
   return new Promise<boolean>(resolve=>el.addEventListener('close',()=>resolve(el.returnValue==='remove'),{once:true}));
 }
 const modal=<dialog ref={dialog} className="confirm" aria-labelledby="confirm-title" aria-describedby="confirm-message">
  <form method="dialog"><h2 id="confirm-title">確認刪除</h2>
   <p id="confirm-message">{message}</p>
   <div className="row"><button className="btn" value="cancel">取消</button><button className="btn danger" value="remove">確認刪除</button></div>
  </form></dialog>;
 return {confirm,modal};
}
