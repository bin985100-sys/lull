const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {authReturn}=require('./navigation.cjs');
const nonce='a'.repeat(32),returned='https://app.lull.website/auth?nonce='+nonce;
assert.equal(authReturn('lull://auth?nonce='+nonce),returned);
for(const url of ['https://evil.example/auth?nonce='+nonce,'lull://evil?nonce='+nonce,'lull://auth/evil?nonce='+nonce,'lull://auth?nonce=%3Cscript%3E','lull://auth'])assert.equal(authReturn(url),null);
let handlers={},urls=[],registered=[],menu;
class Window{constructor(){this.webContents={setWindowOpenHandler(){},on(){}};}loadURL(url){urls.push(url);return Promise.resolve();}once(){}on(){}show(){}focus(){}isMinimized(){return false;}static getAllWindows(){return [];}}
const electron={app:{setName(){},requestSingleInstanceLock:()=>true,on:(key,fn)=>{handlers[key]=fn;},whenReady:()=>Promise.resolve(),getPath:()=>'.',isPackaged:true,setAsDefaultProtocolClient:scheme=>registered.push(scheme)},BrowserWindow:Window,Menu:{buildFromTemplate:v=>v,setApplicationMenu:v=>{menu=v;}},session:{fromPartition:()=>({setPermissionRequestHandler(){},setPermissionCheckHandler(){}})},shell:{openExternal(){}}};
const code=fs.readFileSync(__dirname+'/main.cjs','utf8');
vm.runInNewContext(code,{require:key=>key==='electron'?electron:key==='./navigation.cjs'?{authReturn}:require(key),process:{argv:['Lull.exe'],platform:'win32'},__dirname});
setImmediate(()=>{
  assert.equal(urls[0],'https://app.lull.website/','Fresh desktop must use the authenticated entry route');
  menu[0].submenu[0].click();assert.equal(urls.at(-1),'https://app.lull.website/');
  handlers['second-instance']({},['Lull.exe','lull://auth?nonce='+nonce]);assert.equal(urls.at(-1),returned);
  assert.deepEqual(registered,['lull']);
  console.log('Desktop: fresh entry, refresh, provider return and unsafe URL rejection passed');
});
