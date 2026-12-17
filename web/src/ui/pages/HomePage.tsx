import {Link} from 'react-router-dom';
import {FlowHead} from '../FlowHead';
import {Disclaimer} from '../components/common';
import {useUserData} from '../useUserData';

export function HomePage(){
 const {data,error}=useUserData(1);
 const blocked=data?.profile.latestScreening?.redFlagPositive;
 return <div className="landing">
  <FlowHead mode="home"/>
  <section className="mast">
   <i aria-hidden="true">Motion</i>
   <h1>頸動復健</h1>
   {blocked&&<p role="alert">安全檢查有需要先就醫的項目，訓練已暫停。</p>}
   {error&&<p role="alert">{error}</p>}
   <div className="calls">
    {!blocked&&<Link viewTransition to="/train">開始訓練 <span aria-hidden>↗</span></Link>}
    <Link to="/screening">頸部篩檢 <span aria-hidden>↗</span></Link>
   </div>
  </section>
  <div className="legend"><details><summary>安全與使用說明</summary><Disclaimer/><Link to="/help">操作說明 ↗</Link></details>
   <span>拖曳旋轉　 /　滾輪縮放</span></div>
 </div>
}
