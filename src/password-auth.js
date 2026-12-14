const control=/[\u0000-\u001f\u007f\u2028\u2029]/;
const defaults={login:'登录未完成，请检查网络后重试',reset:'重置邮件未发送，请检查网络后重试',password:'密码设置未完成，请重新登录后重试'};

function failure(message,code){const error=new Error(message);error.name='PasswordAuthError';error.code=code;return error}
function emailAddress(value){
 if(typeof value!=='string'||value.length>254||control.test(value))throw failure('请填写有效的邮箱地址','INVALID_EMAIL');
 const email=value.trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw failure('请填写有效的邮箱地址','INVALID_EMAIL');
 return email;
}
function passwordValue(value){if(typeof value!=='string'||!value.length)throw failure('请填写密码','MISSING_PASSWORD');return value}
function resetDestination(value){
 if(typeof value!=='string'||control.test(value))throw failure('密码重置返回地址无效','INVALID_REDIRECT');
 let url;try{url=new URL(value.trim())}catch{throw failure('密码重置返回地址无效','INVALID_REDIRECT')}
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw failure('密码重置返回地址无效','INVALID_REDIRECT');
 return url.href;
}
function translated(error,operation){
 const code=typeof error?.code==='string'?error.code.toLowerCase():'',message=typeof error?.message==='string'?error.message.toLowerCase():'';
 if(code==='invalid_credentials'||/invalid login credentials|invalid credentials/.test(message))return failure('邮箱或密码不正确，请重新输入','INVALID_CREDENTIALS');
 if(code==='email_not_confirmed'||/email (?:is )?not confirmed/.test(message))return failure('邮箱尚未验证，请先点击邮箱中的验证链接','EMAIL_NOT_CONFIRMED');
 if(['provider_disabled','email_provider_disabled'].includes(code)||/(?:email|password).*(?:provider|logins?).*(?:disabled|not enabled)|provider.*disabled/.test(message))return failure('当前尚未启用邮箱密码登录，请联系管理员开启','PASSWORD_PROVIDER_DISABLED');
 if(code==='weak_password'||/weak password|password.*(?:at least|too short|too weak)/.test(message))return failure('密码强度不足，请使用至少 8 位且更复杂的密码','WEAK_PASSWORD');
 if(code==='same_password'||/new password.*different/.test(message))return failure('新密码不能与原密码相同','SAME_PASSWORD');
 if(['reauthentication_needed','reauthentication_not_valid','session_not_found','refresh_token_not_found','refresh_token_already_used'].includes(code)||/reauthentication|re-authentication|recent (?:sign.?in|login)|reauthenticate/.test(message))return failure('请先重新登录当前账号，再设置密码','REAUTHENTICATION_REQUIRED');
 if(['over_email_send_rate_limit','over_request_rate_limit'].includes(code))return failure('请求过于频繁，请稍后重试','RATE_LIMITED');
 return failure(defaults[operation],'PASSWORD_AUTH_FAILED');
}
async function perform(auth,method,payload,operation){
 if(typeof auth?.[method]!=='function')throw failure('邮箱密码登录服务尚未就绪，请刷新后重试','AUTH_UNAVAILABLE');
 let result;try{result=await auth[method](...payload)}catch(error){throw translated(error,operation)}
 if(!result||typeof result!=='object'||Array.isArray(result)||!('error' in result))throw failure(defaults[operation],'PASSWORD_AUTH_FAILED');
 if(result.error)throw translated(result.error,operation);
 // Supabase's auth event handles the session. Do not return its credentials.
 return {ok:true};
}

export async function emailPasswordSignIn(auth,{email,password}={}){
 const credentials={email:emailAddress(email),password:passwordValue(password)};
 return perform(auth,'signInWithPassword',[credentials],'login');
}
export async function sendPasswordReset(auth,{email,redirectTo}={}){
 const address=emailAddress(email),destination=resetDestination(redirectTo);
 return perform(auth,'resetPasswordForEmail',[address,{redirectTo:destination}],'reset');
}
export async function setWorkbenchPassword(auth,{password,confirmation}={}){
 const value=passwordValue(password);
 if(value.length<8)throw failure('新密码至少需要 8 个字符','PASSWORD_TOO_SHORT');
 if(typeof confirmation!=='string'||value!==confirmation)throw failure('两次输入的密码不一致','PASSWORD_MISMATCH');
 return perform(auth,'updateUser',[{password:value}],'password');
}
