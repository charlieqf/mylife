const { apiBaseUrl } = require('../config');
const baseUrl = apiBaseUrl.replace(/\/+$/, '');
const configured = /^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?(?:\/[a-z0-9_-]+)*$/i.test(baseUrl);
let currentSession;
let loginRequest;

function request(path, { method = 'GET', data, audio = false, token, contentType } = {}) {
  return new Promise((resolve, reject) => {
    const header = token ? { Authorization: 'Bearer ' + token } : {};
    if (contentType) header['Content-Type'] = contentType;
    wx.request({
      url: baseUrl + path,
      method,
      data,
      dataType: audio ? 'text' : 'json',
      responseType: audio ? 'arraybuffer' : 'text',
      header,
      success(response) {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          const error = new Error('服务暂时不可用');
          error.status = response.statusCode;
          error.body = response.data;
          reject(error);
          return;
        }
        resolve(response.data);
      },
      fail: () => reject(new Error('网络连接失败，请稍后重试'))
    });
  });
}

function login() {
  if (loginRequest) return loginRequest;
  loginRequest = new Promise((resolve, reject) => {
    wx.login({
      success: ({ code }) => code ? resolve(code) : reject(new Error('没有取得微信登录凭证')),
      fail: () => reject(new Error('微信登录暂时不可用'))
    });
  }).then(code => request('/wechat/login', { method: 'POST', data: { code } }))
    .then(session => {
      if (!session || !session.account || !session.token) throw new Error('登录响应无效');
      currentSession = session;
      return session;
    });
  loginRequest.then(() => { loginRequest = null; }, () => { loginRequest = null; });
  return loginRequest;
}

async function call(path, options) {
  const session = currentSession || await login();
  try {
    return await request(path, { ...options, token: session.token });
  } catch (error) {
    if (error.status !== 401) throw error;
    const renewed = currentSession === session ? await login() : currentSession;
    if (renewed.account !== session.account) {
      throw new Error('微信账号已切换，请重新打开小程序');
    }
    return request(path, { ...options, token: renewed.token });
  }
}

function message(error) {
  if (error.status === 401) return '微信登录未通过，请稍后重试';
  if (error.status === 429) return '服务正忙，稍等一会儿再试';
  if (error.status) return '服务暂时不可用，请稍后重试';
  return error.message || '出错了，请稍后重试';
}

function previewAvailable() {
  const { miniProgram } = wx.getAccountInfoSync();
  return !configured && miniProgram.envVersion === 'develop';
}

module.exports = {
  configured,
  previewAvailable,
  login,
  get: path => call(path),
  post: (path, data, audio = false) => call(path, { method: 'POST', data, audio }),
  transcribe: (persona, data) => call('/asr?p=' + persona, { method: 'POST', data, contentType: 'audio/wav' }),
  message
};
