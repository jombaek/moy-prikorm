import family from '../worker.mjs';

export default {fetch(request,env) {
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
  const origin=url.origin;
  url.pathname=url.pathname.slice('/api'.length);
  const apiRequest=new Request(url,request);
  // Browsers can omit Origin on same-origin GET requests.
  if(!apiRequest.headers.has('Origin') && request.method==='GET' &&
      request.headers.get('Sec-Fetch-Site')==='same-origin') apiRequest.headers.set('Origin',origin);
  return family.fetch(apiRequest,{...env,APP_ORIGIN:origin});
}};
