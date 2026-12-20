const path=require('path');
const fs=require('fs');
const mf='android/app/src/main/AndroidManifest.xml';
let s=fs.readFileSync(mf,'utf8');
if(!s.includes('testyourself')){
  const intent=`<intent-filter><action android:name="android.intent.action.VIEW" /><category android:name="android.intent.category.DEFAULT" /><category android:name="android.intent.category.BROWSABLE" /><data android:scheme="testyourself" android:host="auth-callback" /></intent-filter>`;
  s=s.replace('</activity>', intent+'</activity>');
  fs.writeFileSync(mf,s);
}
console.log('android deep link ready');
// App icon: use the brand icon for launcher mipmaps when present.
try {
  const srcIcon = 'build/icon.png';
  if (fs.existsSync(srcIcon)) {
    const resDir = 'android/app/src/main/res';
    for (const d of fs.readdirSync(resDir)) {
      if (!d.startsWith('mipmap')) continue;
      for (const f of fs.readdirSync(path.join(resDir, d))) {
        if (/ic_launcher.*\.png$/.test(f)) fs.copyFileSync(srcIcon, path.join(resDir, d, f));
      }
    }
    console.log('android launcher icon ready');
  }
} catch (e) { console.log('icon patch skipped:', e.message); }
