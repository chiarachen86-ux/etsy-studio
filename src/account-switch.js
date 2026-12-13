export function googleAccountLoginOptions(redirectTo){
 return {provider:'google',options:{redirectTo,scopes:'openid email profile',queryParams:{prompt:'select_account'}}};
}

export async function switchGoogleAccount(auth,{redirectTo,reset}){
 if(typeof auth?.signOut!=='function'||typeof auth?.signInWithOAuth!=='function'||typeof reset!=='function')throw new TypeError('切换账号配置无效');
 const {error}=await auth.signOut({scope:'local'});if(error)throw error;
 await reset();
 const result=await auth.signInWithOAuth(googleAccountLoginOptions(redirectTo));if(result.error)throw result.error;
 return result;
}
