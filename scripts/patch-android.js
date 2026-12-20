const fs=require('fs');
const mf='android/app/src/main/AndroidManifest.xml';
let s=fs.readFileSync(mf,'utf8');
if(!s.includes('testyourself')){
  const intent=`<intent-filter><action android:name="android.intent.action.VIEW" /><category android:name="android.intent.category.DEFAULT" /><category android:name="android.intent.category.BROWSABLE" /><data android:scheme="testyourself" android:host="auth-callback" /></intent-filter>`;
  s=s.replace('</activity>', intent+'</activity>');
  fs.writeFileSync(mf,s);
}
console.log('android deep link ready');
