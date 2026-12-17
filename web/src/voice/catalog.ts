import { ROM_SPEECH, SPEECH, ROM_SHORT, JPE_SPEECH, JPE_FLAG_LABEL } from '../i18n/zh-TW';
import {ROM_FLAG_TEXT} from '../screening/rom/romMachine';
import {NDI_ITEMS} from '../screening/ndiItems';
import {RED_FLAG_QUESTIONS, QUICK_CHECK_QUESTIONS} from '../screening/redFlags';
import {GAME_INFO} from '../games/gameInfo';

export const copy = {
 preview:'您好，歡迎使用頸動復健。接下來，我會陪伴您完成今天的訓練。請放鬆肩膀，準備好後，我們就開始囉。',
 disconnected:'目前裝置連線已中斷。請先停止操作，並確認裝置狀態。',
 connected:'已收到姿勢訊號。',
 preparation:'請坐有靠背的椅子，背貼椅背、雙腳踩地、雙手放在大腿上，量測過程中軀幹不要動。',
 jpe:'睜眼看著畫面中央的圓點，保持不動。聽到「請閉上眼睛」就閉眼。聽提示把頭轉到一側底，再回到「你覺得的正中」，停住不動。聽到「可以張開眼睛」再張眼。',
 stop:'你有以下狀況，這類症狀需要醫師先評估，系統已暫停所有運動訓練：',
 blocked:'出現新的手臂麻木無力或轉頭頭暈時，請先就醫確認，今天不要做頸部運動。',
 report:'篩檢報告已完成。',
 done:'問卷已完成，謝謝您的填寫。',
 gameDone:'訓練已結束，請放鬆',
 unavailable:'不適用：我平常沒有開車或騎車的習慣',
 intro:'接下來，我們將進行頸部篩檢。請先確認裝置已經配戴完成。',
 side:'請側身坐，讓耳朵和肩膀都入鏡',
};
export const wear = [
 ['準備頭帶','找到感測盒上的箭頭，讓箭頭朝上。'],
 ['確認配戴位置','將頭帶水平繞過耳朵上方，感測盒置於後腦中央，外殼箭頭朝上。'],
 ['連接裝置','請在下方選擇角度來源。使用頭帶時，按「搜尋並連線頭帶」。'],
 ['確認訊號與校正','查看下方即時狀態，依裝置提示進行裝戴校正。']
];
export const painText=(label:string)=>label+'0 完全不痛。5 中等疼痛。10 能想像最痛。';
export const catalog:Record<string,string>={};
function add(category:string, entries:object){
 for(const [id,v] of Object.entries(entries)) if(typeof v==='string')catalog[category+'.'+id]=v;
}
add('common',copy);
add('device',wear.map(x=>x[1]));
add('screening',SPEECH);add('screening',ROM_SPEECH);add('screening',JPE_SPEECH);
add('direction',Object.values(ROM_SHORT).map(SPEECH.moveToward));
add('retry',[...new Set([...Object.values(ROM_FLAG_TEXT),...Object.values(JPE_FLAG_LABEL)])].map(SPEECH.repeatTrial));
add('screening',['向左轉到底','向右轉到底','請往畫面右側移一點，讓耳朵和肩膀入鏡','請往畫面左側移一點，讓耳朵和肩膀入鏡','畫面已凍結']);
add('countdown',{one:'一',two:'二',three:'三'});
add('calibration',['現在慢慢低頭，下巴往胸口靠，停住','校正完成','請看正前方，保持不動']);
add('questionnaire',['現在頸部的疼痛程度是幾分？','開始前，頸部的疼痛是幾分？','結束後，頸部的疼痛是幾分？'].map(painText));
for(const q of [...RED_FLAG_QUESTIONS,...QUICK_CHECK_QUESTIONS]) catalog['safety.'+q.id]=q.text;
NDI_ITEMS.forEach((item,i)=>{ catalog['ndi.question'+i]=item.title;add('ndi.answer'+i,item.options) });
for(const [key,game] of Object.entries(GAME_INFO))catalog['games.'+key]=game.name+'。'+game.instructions.join('。')+'。';
add('games',['自然坐好、看前方，保持不動','下巴水平往後收，保持不動','放鬆','頭保持水平，下巴往後收','到達目標，請維持','未偵測到動作，請重新校正','放鬆休息五秒','請閉眼，憑感覺慢慢轉回寶藏位置並停住','可以張開眼睛，這一輪尚未停穩','可以張開眼睛','訓練暫停，可以張開眼睛','訓練已結束，可以張開眼睛','已恢復，請繼續','訊號中斷，已暫停。請確認頭帶或鏡頭，恢復後會自動繼續。','側拍鏡頭看不到你，已暫停。請讓耳朵和肩膀入鏡。','3D 顯示暫時中斷，遊戲已暫停。恢復後會自動繼續。']);

export const consentDemo='這個系統是什麼。這是大學專題製作的頸部功能篩檢與復健輔助工具，不是醫療器材，也沒有經過臨床驗證。篩檢結果只代表可能需要注意的地方，不能取代醫師或物理治療師的診斷。什麼時候不要使用。頭頸部剛受過外傷、手臂麻木無力、轉頭會頭暈或視線異常、不明原因體重減輕、發燒或夜間劇痛：請先就醫。運動中疼痛明顯增加、頭暈、噁心、手麻：立即按「停止」或Esc，休息並諮詢專業人員。資料怎麼使用。模擬資料暫存於本分頁，重新整理後重設。鏡頭影像只在你的電腦上即時運算，不會上傳也不會儲存。AI教練（可在設定關閉）只把去識別化的統計數字經本機伺服器送給GoogleGemini，不含姓名或影像；Gemini免費方案送出的內容可能被Google用來改善產品。';
export const consentLocal='這個系統是什麼。這是大學專題製作的頸部功能篩檢與復健輔助工具，不是醫療器材，也沒有經過臨床驗證。篩檢結果只代表可能需要注意的地方，不能取代醫師或物理治療師的診斷。什麼時候不要使用。頭頸部剛受過外傷、手臂麻木無力、轉頭會頭暈或視線異常、不明原因體重減輕、發燒或夜間劇痛：請先就醫。運動中疼痛明顯增加、頭暈、噁心、手麻：立即按「停止」或Esc，休息並諮詢專業人員。資料怎麼使用。篩檢與訓練的摘要數字存在這台電腦的本機資料庫（SQLite），不會上傳到雲端；你可以隨時刪除。鏡頭影像只在你的電腦上即時運算，不會上傳也不會儲存。AI教練（可在設定關閉）只把去識別化的統計數字經本機伺服器送給GoogleGemini，不含姓名或影像；Gemini免費方案送出的內容可能被Google用來改善產品。';
add('consent',[consentDemo,consentLocal]);

add('training',Array.from({length:10},(_,i)=>'第 '+(i+1)+' 次，下巴水平往後收'));
add('device',{missing:'還沒有頭部角度來源。請先到「裝置」頁連線頭帶，或選擇鏡頭／模擬，再回到這裡。',calibration:'每次戴上頭帶先做一次：看正前方不動 1.5 秒，聽到提示音後慢慢低頭停住 1 秒。'});
add('result',{cva:'頭部前傾角量測完成',eyes:SPEECH.openEyes+'。'+SPEECH.jpeDone,center:SPEECH.openEyes+'。'+SPEECH.lookCenter});
