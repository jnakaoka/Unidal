const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');const ts=require('typescript');
function guard(env){const c={exports:{},URL,process:{env}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/utils/faceEnvironment.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,c);return c.exports.requireFaceApi;}
const common={EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED:'true',EXPO_PUBLIC_FACE_PILOT_ENABLED:'true'};
test('piloto exige flag explicita e HTTPS canonico; laboratorio permanece separado',()=>{
  assert.doesNotThrow(guard({...common,EXPO_PUBLIC_API_BASE_URL:'https://api.unidal.pt'}));
  for(const url of ['http://api.unidal.pt','https://api.unidal.pt:8443','https://outra-api.pt','http://10.78.156.75:8001','https://user:password@api.unidal.pt','https://api.unidal.pt/path']) assert.throws(guard({...common,EXPO_PUBLIC_API_BASE_URL:url}));
  assert.throws(guard({EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED:'true',EXPO_PUBLIC_API_BASE_URL:'https://api.unidal.pt'}),/produção/);
  assert.throws(guard({EXPO_PUBLIC_API_BASE_URL:'https://api.unidal.pt',EXPO_PUBLIC_FACE_PILOT_ENABLED:'true'}),/desativada/);
});
