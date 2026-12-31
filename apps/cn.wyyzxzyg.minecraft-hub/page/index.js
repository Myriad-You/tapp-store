var PlayerProfiles=require('./player.js');
var localeOff=null;
Tapp.lifecycle.onReady(async function(){
  await Promise.allSettled([globalThis.MinecraftHub.init(),PlayerProfiles.init()]);
  if(Tapp.ui&&typeof Tapp.ui.onLocaleChange==='function'){
    localeOff=Tapp.ui.onLocaleChange(function(){
      if(globalThis.MinecraftHub.onLocaleChange)globalThis.MinecraftHub.onLocaleChange();
      if(PlayerProfiles.onLocaleChange)PlayerProfiles.onLocaleChange();
    });
  }
});
if(Tapp.lifecycle.onDestroy)Tapp.lifecycle.onDestroy(function(){
  PlayerProfiles.destroy();
  if(typeof localeOff==='function')localeOff();
  if(globalThis.MinecraftHub.destroy)globalThis.MinecraftHub.destroy();
});
