const assert = require('node:assert/strict');
require('../app/src/main/assets/updates.js');
const {compare,releaseInfo,trustedLink}=globalThis.RTUpdates;
assert.equal(compare('v1.10.0','1.9.9'),1);
assert.equal(compare('1.6.1','v1.6.1'),0);
assert.equal(compare('1.6.0','1.6.1'),-1);
assert.equal(compare('2.0.0','1.99.99'),1);
for(const invalid of ['v1.6','1.06.0','1.6.2-beta.01','1.6.2-beta..1','1.6.2-beta_1','oops','1.6.1\n','9007199254740992.0.0']) assert.throws(()=>compare(invalid,'1.6.1'));
const base='https://github.com/xiankaishan4-commits/Registro-Temperaturas/releases/';
const release={draft:false,prerelease:false,tag_name:'v1.6.2',html_url:base+'tag/v1.6.2',assets:[]};
assert.equal(releaseInfo(release,'1.6.1').newer,true);
assert.equal(releaseInfo(release,'1.6.2').newer,false);
assert.equal(releaseInfo(release,'2.0.0').newer,false);
assert.equal(releaseInfo(release,'1.6.1').apk,null);
for(const bad of [null,{}, {...release,draft:true},{...release,prerelease:true},{...release,tag_name:'v1.6.2-rc.1'},{...release,html_url:'https://evil.test/release'}]) assert.throws(()=>releaseInfo(bad,'1.6.1'));
for(const url of ['http://github.com/x.apk',base+'download/v1/a.apk?x=1',base+'download/v1/a.apk#x',base+'download/v1/a.exe','javascript:alert(1)','https://github.com.evil.test/x.apk']) assert.equal(trustedLink(url,'download'),false);
console.log('Updates: numeric stable versions, latest/older, invalid responses and trusted download links passed');

assert.equal(compare('1.7.0-beta.1','1.6.1'),1);
assert.equal(compare('1.7.0-beta.1','1.7.0'),-1);
assert.equal(compare('1.7.0-beta.10','1.7.0-beta.2'),1);
assert.equal(compare('1.7.0-beta.1+build2','1.7.0-beta.1'),0);
assert.equal(compare('1.7.0-beta','1.7.0-beta.1'),-1);
assert.equal(compare('1.7.0-1','1.7.0-alpha'),-1);
assert.equal(releaseInfo(release,'1.7.0-beta.1').newer,false);
assert.equal(releaseInfo({...release,tag_name:'v1.7.0'},'1.7.0-beta.1').newer,true);
console.log('Beta versions: stable upgrade detection, no downgrade, SemVer ordering passed');

const tag='v1.8.0-beta.1';
const url=base+'download/'+tag+'/Registro_Temperaturas_'+tag+'_Firmado.apk';
const digest='sha256:'+'f'.repeat(64);
const asset={browser_download_url:url,state:'uploaded',size:100,digest};
const beta={tag_name:tag,html_url:base+'tag/'+tag,draft:false,prerelease:true,assets:[asset]};
assert.equal(releaseInfo(beta,'1.7.0',true).newer,true);
assert.equal(releaseInfo(beta,'1.7.0',true).digest,digest);
assert.equal(releaseInfo(beta,'1.8.0-beta.1',true).newer,false);
assert.equal(releaseInfo({...beta,assets:[{...asset,digest:'sha256:123'}]},'1.7.0',true).digest,null);
for(const wrong of ['v1.8.0-beta-tiendas.4','v9.0.0-beta.1+other','v1.8.0-rc.1','v1.8.0']) {
  assert.throws(()=>releaseInfo({...beta,tag_name:wrong,html_url:base+'tag/'+wrong},'1.7.0',true));
}
for(const bad of [{state:'new'},{size:0},{browser_download_url:url+'?x'},{browser_download_url:url.replace('Registro_Temperaturas','Temperaturas_BETA')}]){
  const found=releaseInfo({...beta,assets:[{...asset,...bad}]},'1.7.0',true);
  assert.equal(found.apk,null);
  assert.equal(found.digest,null);
}
console.log('Beta channel, app-specific APK and digest filtering passed');
