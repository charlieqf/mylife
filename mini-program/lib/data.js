const prefix = 'mylife.wx.v1.';
const personas = {
  bange: {
    id: 'bange', name: '导师', purpose: '理一理思路', description: '一起拆开纠结，看看你真正想弄清的是什么。',
    opener: '有什么事情，你已经在心里想过好几遍？',
    starters: ['有件事我一直想不明白', '我在纠结要不要辞职', '别顺着我说']
  },
  pingzuo: {
    id: 'pingzuo', name: '伙伴', purpose: '坐下来聊聊', description: '想说就说，今天可以慢一点。',
    opener: '坐吧。今天有什么话，你想找个地方放一放？',
    starters: ['今天说不上来，就是闷', '有句话我一直在心里回放', '我只想说说']
  }
};
const ids = Object.keys(personas);

function emptyState() {
  return {
    profile: { nick: '', date: '', time: '', slot: '', city: '', mbti: '', blood: '', feedback: {} },
    interests: [],
    sessions: [],
    cardDay: null,
    onboarded: false,
    chats: { bange: [], pingzuo: [] },
    voice: {
      bange: { gender: 'male', cps: 5.6, auto: true },
      pingzuo: { gender: 'male', cps: 5.6, auto: true }
    }
  };
}

function readState(account) {
  const defaults = emptyState();
  const file = stateFile(account);
  const fs = file && wx.getFileSystemManager();
  let stored;
  if (fs) {
    try {
      fs.accessSync(file);
      stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      if (!String(error.errMsg || error.message).match(/no such file|not exist|ENOENT/i)) throw error;
    }
  }
  stored = stored || wx.getStorageSync(prefix + account);
  if (!stored) return defaults;
  const profile = { ...defaults.profile, ...stored.profile };
  if (typeof profile.feedback === 'number') profile.feedback = { mbti: profile.feedback };
  return { ...defaults, ...stored, onboarded: stored.onboarded ?? true, profile };
}

function saveState(account, state) {
  const key = prefix + account;
  const file = stateFile(account);
  if (!file) {
    if (state) wx.setStorageSync(key, state);
    else wx.removeStorageSync(key);
    return;
  }
  const fs = wx.getFileSystemManager();
  if (state) {
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(state), 'utf8');
    fs.renameSync(temp, file);
  } else {
    for (const path of [file, file + '.tmp']) {
      try {
        fs.unlinkSync(path);
      } catch (error) {
        if (!String(error.errMsg || error.message).match(/no such file|not exist|ENOENT/i)) throw error;
      }
    }
  }
  wx.removeStorageSync(key);
}

function stateFile(account) {
  const root = wx.env?.USER_DATA_PATH;
  return root && /^[a-zA-Z0-9_-]{1,48}$/.test(account) ? root + '/mylife-state-' + account + '.json' : '';
}

function history(messages) {
  return sessionMessages(messages).filter(message => !message.failed && ['user', 'assistant', 'card'].includes(message.role))
    .slice(-16).map(message => ({
      role: message.role === 'user' ? 'user' : 'assistant',
      content: message.role === 'card' ? '彩虹卡：「' + message.text + '」' :
        (message.picture || message.isPicture) ? '【图片】' + (message.seen || '（这张图没看成，不知道上面是什么）').slice(0, 1500) :
          message.text.slice(0, message.role === 'user' ? 2000 : 1000)
    }));
}

function sessionMessages(messages, now = Date.now()) {
  let start = messages.length;
  let nextTime = now;
  while (start > 0) {
    const message = messages[start - 1];
    if (message.role === 'divider' || (message.at && nextTime - message.at >= 7200000)) break;
    if (message.at) nextTime = message.at;
    start--;
  }
  return messages.slice(start);
}

function notice(title) {
  wx.showToast({ title, icon: 'none' });
}

function confirm(title, content) {
  return new Promise(resolve => wx.showModal({
    title, content, confirmText: '确认', success: result => resolve(result.confirm), fail: () => resolve(false)
  }));
}

module.exports = { personas, ids, history, sessionMessages, emptyState, readState, saveState, notice, confirm };
