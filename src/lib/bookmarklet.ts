export const CLIP_MESSAGE = "globalpulse:clip";
export const CLIP_READY = "globalpulse:ready";
export const CLIP_ACK = "globalpulse:ack";

/**
 * The bookmarklet runs on the job board's page. Posting straight to our API would be blocked by
 * those sites' CSP and would need an open write endpoint, so it opens this app in a tab and hands
 * the captured cards over with postMessage; the app normalizes and stores them in the browser.
 */
export function buildBrowserBookmarklet(appOrigin: string): string {
  const origin = appOrigin.replace(/\/$/, "");
  const script = `
(function(){
  var APP=${JSON.stringify(origin)};
  var jobs=[];
  function txt(v){return typeof v==='string'?v:'';}
  function place(loc){
    if(!loc)return '';
    var list=Array.isArray(loc)?loc:[loc];
    return list.map(function(l){
      var a=(l&&l.address)||{};
      if(typeof a==='string')return a;
      return [txt(a.addressLocality),txt(a.addressRegion),txt(a.addressCountry&&a.addressCountry.name||a.addressCountry)].filter(Boolean).join(', ');
    }).filter(Boolean).join(' | ');
  }
  document.querySelectorAll('script[type="application/ld+json"]').forEach(function(s){
    try{
      var data=JSON.parse(s.textContent||'{}');
      var arr=Array.isArray(data)?data:(data['@graph']||[data]);
      arr.forEach(function(item){
        var t=item&&item['@type'];
        if(t==='JobPosting'||(Array.isArray(t)&&t.indexOf('JobPosting')>-1)){
          var remote=item.jobLocationType==='TELECOMMUTE';
          var req=item.applicantLocationRequirements;
          var reqNames=(Array.isArray(req)?req:req?[req]:[]).map(function(r){return txt(r&&r.name);}).filter(Boolean).join(', ');
          var where=[remote?'Remote':'',reqNames,place(item.jobLocation)].filter(Boolean).join(' - ');
          jobs.push({
            title:txt(item.title||item.name)||document.title,
            company:txt(item.hiringOrganization&&item.hiringOrganization.name),
            sourceUrl:txt(item.url)||location.href,
            applyUrl:txt(item.url)||location.href,
            locationRaw:where,
            descriptionHtmlOrText:txt(item.description).slice(0,20000),
            publishedRaw:txt(item.datePosted)||null
          });
        }
      });
    }catch(e){}
  });
  if(jobs.length===0){
    Array.from(document.querySelectorAll('a[href]')).filter(function(a){
      var t=(a.innerText||'').trim();
      return t.length>=6&&t.length<=100&&/(job|career|opening|position|role)/i.test(a.href)&&/^https?:/.test(a.href);
    }).slice(0,40).forEach(function(a){
      jobs.push({
        title:a.innerText.trim(),
        company:'',
        sourceUrl:a.href,
        applyUrl:a.href,
        locationRaw:'',
        descriptionHtmlOrText:((a.closest('li,article,div')||a).innerText||'').slice(0,800)
      });
    });
  }
  if(jobs.length===0){alert('GlobalPulse: no job cards detected on this page.');return;}
  var w=window.open(APP+'/?clip=1','globalpulse_clip');
  if(!w){alert('GlobalPulse: allow pop-ups for this site so the jobs can be handed to the app.');return;}
  var payload={type:'${CLIP_MESSAGE}',originHost:location.hostname,items:jobs.slice(0,200)};
  var sent=false;
  function onMsg(e){
    if(e.origin!==APP||!e.data)return;
    if(e.data.type==='${CLIP_READY}'&&!sent){sent=true;w.postMessage(payload,APP);}
    if(e.data.type==='${CLIP_ACK}'){window.removeEventListener('message',onMsg);}
  }
  window.addEventListener('message',onMsg);
  setTimeout(function(){
    window.removeEventListener('message',onMsg);
    if(!sent)alert('GlobalPulse: the app tab did not respond. Make sure '+APP+' loads, then click the bookmarklet again.');
  },30000);
})();
  `
    .replace(/\s+/g, " ")
    .trim();

  return `javascript:${encodeURIComponent(script)}`;
}
