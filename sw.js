// 설치형 앱(홈 화면 바로가기)도 열 때마다 서버의 최신 index.html로 시작하게 한다.
// 화면 문서만 HTTP 캐시를 건너뛰어 받고, 다른 파일과 오프라인 저장은 다루지 않는다.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.mode!=='navigate'||request.method!=='GET')return;
  event.respondWith(fetch(request,{cache:'no-store'}));
});
