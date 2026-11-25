export function buildBrowserBookmarklet(appOrigin: string, ingestSecret?: string): string {
  const endpoint = `${appOrigin.replace(/\/$/, "")}/api/ingest`;
  const script = `
(function(){
  var jobs=[];
  var ldScripts=document.querySelectorAll('script[type="application/ld+json"]');
  ldScripts.forEach(function(s){
    try{
      var data=JSON.parse(s.textContent||'{}');
      var arr=Array.isArray(data)?data:(data['@graph']||[data]);
      arr.forEach(function(item){
        if(item && (item['@type']==='JobPosting' || (Array.isArray(item['@type']) && item['@type'].indexOf('JobPosting')>-1))){
          jobs.push({
            title:item.title||item.name||document.title,
            company:(item.hiringOrganization&&item.hiringOrganization.name)||location.hostname,
            sourceUrl:item.url||location.href,
            applyUrl:item.url||location.href,
            locationRaw:(item.jobLocationType==='TELECOMMUTE'?'Remote ':'')+(item.jobLocation&&item.jobLocation.address&&item.jobLocation.address.addressCountry||''),
            descriptionHtmlOrText:item.description||'',
            publishedRaw:item.datePosted||null
          });
        }
      });
    }catch(e){}
  });
  if(jobs.length===0){
    var links=Array.from(document.querySelectorAll('a[href]')).filter(function(a){
      var t=(a.innerText||'').trim();
      return t.length>=6 && t.length<=100 && /(job|career|opening|position|role)/i.test(a.href);
    }).slice(0,30);
    links.forEach(function(a){
      jobs.push({
        title:a.innerText.trim(),
        company:location.hostname.replace(/^www\\./,''),
        sourceUrl:a.href,
        applyUrl:a.href,
        locationRaw:document.body.innerText.indexOf('Remote')>-1?'Remote':'Check Page',
        descriptionHtmlOrText:(a.closest('li,article,div')||a).innerText.slice(0,500)
      });
    });
  }
  if(jobs.length===0){alert('GlobalPulse: No structured job cards detected on this tab.');return;}
  fetch(${JSON.stringify(endpoint)},{
    method:'POST',
    headers:{'Content-Type':'application/json'${ingestSecret ? `,'x-ingest-secret':${JSON.stringify(ingestSecret)}` : ""}},
    body:JSON.stringify({rawItems:jobs,originHost:location.hostname})
  }).then(function(r){return r.json();}).then(function(res){
    alert('GlobalPulse synced '+(res.savedJobs||jobs.length)+' jobs from '+location.hostname+'!');
  }).catch(function(err){
    alert('GlobalPulse sync failed: '+err);
  });
})();
  `.replace(/\s+/g, " ").trim();

  return `javascript:${encodeURIComponent(script)}`;
}
