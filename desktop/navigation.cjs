const HOME='https://app.lull.website';
// A provider return may only open our auth screen, never an arbitrary renderer URL.
function authReturn(value){
  try{const url=new URL(value);if(url.protocol!=='lull:'||url.hostname!=='auth'||(url.pathname&&url.pathname!=='/'))return null;
    const nonce=url.searchParams.get('nonce');if(!nonce||!/^[a-zA-Z0-9_-]{16,160}$/.test(nonce))return null;
    return HOME+'/auth?'+new URLSearchParams({nonce});
  }catch{return null;}
}
module.exports={authReturn};
