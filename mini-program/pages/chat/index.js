const api = require('../../lib/api');
const { personas, ids, history, sessionMessages, notice } = require('../../lib/data');
const { context } = require('../../lib/portrait');
const { cards, topics } = require('../../lib/catalog');
const media = require('../../lib/media');
const ratings = ['更糟', '有点糟', '差不多', '好一点', '更好'];
const cardRequest = /彩虹卡|抽张卡|抽一张卡|抽个卡/;
const listenRequest = /只想说说|只想倾诉|别分析|不要分析|不要讲道理|你就听着/;
const identityRequest = /你是谁|你是真人|你是人吗|你是AI|你是机器人/i;

function makeMessage(role, text, fields = {}) {
  const at = Date.now();
  return { id: 'm' + at.toString(36) + Math.random().toString(36).slice(2, 9), at, role, text, ...fields };
}

function dayKey() {
  const today = new Date();
  return [today.getFullYear(), today.getMonth() + 1, today.getDate()].join('-');
}

function fixedReply(id, text) {
  if (identityRequest.test(text)) {
    return id === 'bange' ? '我是导师，是 AI。知道的都是你跟我说过的。' : '我是伙伴，是 AI。可以安安静静陪你聊一会儿。';
  }
  if (id === 'bange' && listenRequest.test(text)) return '好，刀先收起来，不拆了。你说，我听着。';
  return '';
}

function previewReply(id, text) {
  if (/自杀|轻生|想死(?![你他她])|不想活/.test(text)) {
    return '谢谢你愿意说出来。请先联系身边信任的人，请他们陪在你身边。如果你有立即伤害自己的危险，请联系当地急救服务。';
  }
  if (id === 'pingzuo' && listenRequest.test(text)) return '好，那我就听着。你说。';
  if (id === 'pingzuo') return '我在听。你可以从今天最想说出口的那一句开始。';
  return '这件事里，最难想清楚的是你想怎么选，还是你担心选完以后会发生什么？';
}

Page({
  data: {
    persona: {}, other: {}, messages: [], draft: '', demo: false, auto: true, busy: false, playing: '', anchor: '',
    menu: false, endDialog: false, ratings, rating: 0, note: '', closingLine: '',
    cardColors: [], currentCard: null, offerDailyCard: false, showStarters: false,
    voiceInput: false, recording: false, cancelRecording: false, full: false, selectText: ''
  },

  onLoad({ id, follow } = {}) {
    const app = getApp();
    if (!app.state) return wx.reLaunch({ url: '/pages/home/index' });
    this.app = app;
    this.store = app.state;
    this.id = ids.includes(id) ? id : 'bange';
    this.visible = true;
    this.sequence = 0;
    this.originalPictures = new Map();
    const other = ids.find(value => value !== this.id);
    wx.setNavigationBarTitle({ title: personas[this.id].name });
    const hasTalked = ids.some(persona => app.state.chats[persona].some(message => message.role === 'user'));
    this.setData({
      persona: personas[this.id], other: personas[other], demo: app.demo, auto: app.state.voice[this.id].auto,
      offerDailyCard: hasTalked && this.store.cardDay?.date !== dayKey(), full: Boolean(this.store.chatFull)
    });
    this.render();
    const lastLocal = this.list().slice(-1)[0];
    const lastShared = this.store.chats[other].filter(message => message.role === 'user').slice(-1)[0];
    const newContext = lastLocal && (Date.now() - lastLocal.at > 7200000 || lastShared?.at > lastLocal.at);
    if (!lastLocal || follow || (newContext && !app.demo)) this.opening(follow);
  },

  onShow() {
    this.visible = true;
    if (this.app && this.id) this.setData({ auto: this.app.state.voice[this.id].auto });
  },

  onHide() {
    this.visible = false;
    this.stopAudio();
    if (this.recordStop) this.recordStop(true);
  },

  onUnload() {
    this.visible = false;
    this.closed = true;
    this.stopAudio();
    if (this.dirty && this.app && !this.app.demo) this.fold();
  },

  list() {
    return this.store.chats[this.id];
  },

  render() {
    if (this.closed) return;
    const messages = this.list();
    const last = messages[messages.length - 1];
    this.setData({
      messages, anchor: last ? last.id : '',
      showStarters: !sessionMessages(messages).some(message => message.role === 'user')
    });
  },

  append(message) {
    if (this.store !== this.app.state) return;
    this.store.chats[this.id] = [...this.list(), message];
    if (message.picture) {
      ids.flatMap(id => this.store.chats[id]).filter(item => item.picture)
        .sort((a, b) => b.at - a.at).slice(30).forEach(item => {
          media.removePicture(item.picture);
          delete item.picture;
        });
    }
    this.app.save();
    this.render();
  },

  setBusy(busy) {
    this.busy = busy;
    this.app.writing[this.id] = busy;
    if (!this.closed) this.setData({ busy });
  },

  async opening(follow) {
    this.setBusy(true);
    try {
      const response = this.app.demo || (!follow && !this.list().length) ? null : await api.post('/open', {
        p: this.id, nick: this.app.state.profile.nick, follow
      });
      if (this.closed) return;
      if (response && response.text) {
        if (follow && this.list().length) this.append(makeMessage('divider', '接着上次聊'));
        this.receive(response.text, false, { tid: response.tid });
      } else if (!this.list().length) {
        this.append(makeMessage('assistant', personas[this.id].opener, { fixed: true }));
      }
    } catch (error) {
      if (!this.closed && !this.list().length) {
        this.append(makeMessage('assistant', personas[this.id].opener, { fixed: true }));
      }
    } finally {
      this.setBusy(false);
    }
  },

  draft(event) {
    this.setData({ draft: event.detail.value });
  },

  starter(event) {
    this.sendText(event.currentTarget.dataset.text);
  },

  send() {
    this.sendText(this.data.draft);
  },

  async sendPictures() {
    if (this.busy) return;
    if (this.app.demo) return notice('发图识别需要连接服务');
    let selected;
    try {
      selected = await media.invoke(wx.chooseMedia, { count: 6, mediaType: ['image'], sourceType: ['album', 'camera'] });
    } catch (error) {
      if (!String(error.errMsg).includes('cancel')) notice('没有取得图片，请重试');
      return;
    }
    if (!selected.tempFiles?.length || this.closed || this.busy) return;
    this.setBusy(true);
    this.setData({ offerDailyCard: false });
    const uploads = [];
    try {
      for (const file of selected.tempFiles) {
        if (this.closed || this.store !== this.app.state) break;
        const message = makeMessage('user', '图片', { isPicture: true });
        try {
          message.picture = await media.thumbnail(file.tempFilePath, message.id);
          if (this.closed) {
            media.removePicture(message.picture);
            break;
          }
          this.originalPictures.set(message.id, file.tempFilePath);
          this.append(message);
          uploads.push((async () => {
            const image = await media.readPicture(file.tempFilePath);
            const result = await api.post('/image', { p: this.id, image });
            if (!result.seen) throw new Error('图片没有识别结果');
            message.seen = result.seen;
          })().catch(() => { message.pictureError = true; }));
        } catch (error) {
          notice('有张图片无法打开，请重选');
        }
      }
      await Promise.all(uploads);
      if (this.store === this.app.state) this.app.save();
      if (!this.closed) this.render();
    } finally {
      this.setBusy(false);
    }
    if (!this.closed && uploads.length && this.data.draft.trim()) this.send();
  },

  previewPicture(event) {
    const message = this.list().find(item => item.id === event.currentTarget.dataset.id);
    if (!message?.picture) return;
    const source = this.originalPictures.get(message.id) || message.picture;
    wx.previewImage({ current: source, urls: [source] });
  },

  toggleVoiceInput() {
    if (this.recordStop || this.busy) return;
    if (this.app.demo) return notice('语音识别需要连接服务');
    this.setData({ voiceInput: !this.data.voiceInput });
  },

  recordStart(event) {
    if (this.recordStop || this.busy || this.app.demo) return;
    this.recordStartY = event.touches[0]?.clientY;
    this.setData({ cancelRecording: false });
    this.stopAudio();
    try {
      this.recordStop = media.startRecording(
        () => this.setData({ recording: true }),
        (result, canceled) => this.transcribe(result, canceled),
        () => {
          this.recordStop = null;
          if (!this.closed) {
            this.setData({ recording: false });
            notice('无法录音，请检查微信麦克风权限');
          }
        }
      );
    } catch (error) {
      notice('录音暂不可用');
    }
  },

  recordMove(event) {
    if (!this.recordStop) return;
    const cancelRecording = this.recordStartY - event.touches[0]?.clientY > 64;
    if (cancelRecording !== this.data.cancelRecording) this.setData({ cancelRecording });
  },

  recordEnd() {
    if (this.recordStop) this.recordStop(this.data.cancelRecording);
  },

  recordCancel() {
    if (this.recordStop) this.recordStop(true);
  },

  async transcribe(result, canceled) {
    this.recordStop = null;
    if (this.closed || !this.visible) return;
    this.setData({ recording: false, cancelRecording: false });
    if (canceled) return;
    if (result.duration < 300 || !result.tempFilePath) return notice('录音太短，请再试一次');
    this.setBusy(true);
    let text = '';
    try {
      const fs = wx.getFileSystemManager();
      const audio = await media.invoke(fs.readFile.bind(fs), { filePath: result.tempFilePath });
      if (this.visible && !this.closed) {
        const response = await api.transcribe(this.id, audio.data);
        text = response.text || '';
        if (!text) notice('没听清这段语音，请再试一次');
      }
    } catch (error) {
      if (!this.closed) notice(api.message(error));
    } finally {
      wx.getFileSystemManager().unlink({ filePath: result.tempFilePath, fail() {} });
      this.setBusy(false);
    }
    if (text && this.visible && !this.closed) this.sendText(text);
  },

  editFailed(event) {
    const message = this.list().find(item => item.id === event.currentTarget.dataset.id);
    if (message && message.failed && !this.data.draft) this.setData({ draft: message.text });
  },

  async sendText(value) {
    const text = value.trim();
    if (!text || this.busy) return;
    this.stopAudio();
    this.setData({ cardColors: [], offerDailyCard: false });
    const turn = makeMessage('user', text);
    this.append(turn);
    this.setData({ draft: '' });
    if (cardRequest.test(text)) {
      this.receive(this.store.cardDay?.date === dayKey() ? '彩虹卡一天一张，今天的是这张。' : '好，凭感觉选一个颜色。', false);
      return this.dailyCard();
    }
    this.setBusy(true);
    try {
      const scripted = fixedReply(this.id, text);
      if (scripted) {
        this.dirty = true;
        this.receive(scripted, true);
        if (!this.app.demo) {
          await api.post('/event', { p: this.id, kind: 'local', why: 'fixed', user: text, reply: scripted }).catch(() => {});
          if (this.closed) this.fold();
        }
        return;
      }
      const response = this.app.demo ? { reply: previewReply(this.id, text) } : await api.post('/chat', {
        p: this.id,
        ...context(this.app.state.profile),
        history: history(this.list())
      });
      if (!response || !response.reply) throw new Error('没有收到回复');
      if (response.birth && this.store === this.app.state) {
        const profile = this.store.profile;
        const inferred = response.birth;
        this.store.profile = {
          ...profile, date: profile.date || inferred.date || '', city: profile.city || inferred.city || '',
          time: inferred.time || profile.time, slot: inferred.time ? '' : profile.slot
        };
        this.store.portraitCache = null;
      }
      this.dirty = true;
      this.receive(response.reply, true, { tid: response.tid, model: response.model });
      if (this.closed && !this.app.demo) this.fold();
    } catch (error) {
      turn.failed = true;
      if (this.store === this.app.state) this.app.save();
      if (!this.closed) {
        notice(api.message(error));
        this.render();
      }
    } finally {
      this.setBusy(false);
    }
  },

  receive(text, auto, fields) {
    if (this.store !== this.app.state) return;
    const message = makeMessage('assistant', text, fields);
    this.append(message);
    if (auto && this.visible && this.app.state.voice[this.id].auto && !this.app.demo) this.readAudio(message, false);
  },

  toggleAuto() {
    const voice = this.app.state.voice[this.id];
    voice.auto = !voice.auto;
    this.app.save();
    this.setData({ auto: voice.auto });
    if (!voice.auto) this.stopAudio();
  },

  play(event) {
    const id = event.currentTarget.dataset.id;
    if (id === this.data.playing) return this.stopAudio();
    const message = this.list().find(item => item.id === id);
    if (message) this.readAudio(message, true);
  },

  async readAudio(message, manual, slower = false) {
    if (this.app.demo) {
      if (manual) notice('本地演示不连接语音服务');
      return;
    }
    this.stopAudio();
    const sequence = this.sequence;
    const prefs = { ...this.app.state.voice[this.id] };
    this.setData({ playing: message.id });
    try {
      this.voices = this.voices || await api.get('/voices');
      const voice = prefs.voiceIds?.[prefs.gender] || (this.voices.defaults[this.id] || {})[prefs.gender] ||
        this.voices.voices.find(item => item.gender === prefs.gender)?.id;
      if (!voice) throw new Error('当前音色不可用');
      if (sequence !== this.sequence || !this.visible) return;
      const cps = slower ? Math.max(4, prefs.cps - 0.8) : prefs.cps;
      const data = await api.post('/tts', { p: this.id, v: voice, cps, t: message.text }, true);
      if (sequence !== this.sequence || !this.visible) return;
      const audio = wx.createInnerAudioContext();
      this.audio = audio;
      this.audioPath = wx.env.USER_DATA_PATH + '/' + message.id + '.mp3';
      wx.getFileSystemManager().writeFileSync(this.audioPath, data);
      audio.onEnded(() => { if (sequence === this.sequence) this.stopAudio(); });
      audio.onError(() => {
        if (sequence !== this.sequence) return;
        this.stopAudio();
        if (manual) notice('朗读失败，请稍后重试');
      });
      audio.src = this.audioPath;
      audio.play();
    } catch (error) {
      if (sequence !== this.sequence) return;
      this.stopAudio();
      if (manual) notice(api.message(error));
    }
  },

  stopAudio() {
    this.sequence = (this.sequence || 0) + 1;
    if (this.audio) {
      this.audio.destroy();
      this.audio = null;
    }
    if (this.audioPath) {
      wx.getFileSystemManager().unlink({ filePath: this.audioPath, fail() {} });
      this.audioPath = '';
    }
    if (!this.closed && this.data.playing) this.setData({ playing: '' });
  },

  switchPersona() {
    const id = this.data.other.id;
    if (this.app.writing[id]) return notice('那边还有一条消息在处理，请稍候');
    if (!this.busy) wx.redirectTo({ url: '/pages/chat/index?id=' + id });
  },

  toggleMenu() {
    this.setData({ menu: !this.data.menu });
  },

  openSection(event) {
    this.setData({ menu: false });
    const section = event.currentTarget.dataset.section;
    const url = section === 'portrait' ? '/pages/profile/index?mode=portrait' :
      '/pages/settings/index?section=' + section + '&persona=' + this.id;
    wx.navigateTo({ url });
  },

  toggleFull() {
    this.store.chatFull = !this.store.chatFull;
    this.app.save();
    this.setData({ full: this.store.chatFull });
  },

  gripStart(event) {
    this.gripY = event.touches[0]?.clientY;
  },

  gripEnd(event) {
    const distance = event.changedTouches[0]?.clientY - this.gripY;
    if ((distance < -24 && !this.data.full) || (distance > 24 && this.data.full)) this.toggleFull();
  },

  copyMessage(event) {
    const message = this.list().find(item => item.id === event.currentTarget.dataset.id);
    if (message?.text) wx.setClipboardData({ data: message.text });
  },

  chooseText(event) {
    const message = this.list().find(item => item.id === event.currentTarget.dataset.id);
    if (message?.text) this.setData({ selectText: message.text });
  },

  closeText() {
    this.setData({ selectText: '' });
  },

  hotTopic() {
    if (this.busy) return;
    const selected = topics.filter(item => !this.store.hiddenTopics?.includes(item.id));
    const preferred = selected.filter(item => this.store.interests.includes(item.tag));
    const list = preferred.length ? preferred : selected;
    if (!list.length) return notice('暂无热点话题');
    const topic = list[new Date().getDate() % list.length];
    this.setData({ menu: false });
    this.append(makeMessage('topic', topic.title, { topic: topic.id, detail: topic.sum }));
    this.receive(topic[this.id][0], true);
  },

  replyTopic(event) {
    if (this.busy) return;
    const topic = topics.find(item => item.id === event.currentTarget.dataset.id);
    if (!topic) return;
    this.append(makeMessage('user', '聊聊这个：' + topic.title));
    this.receive(topic[this.id][1], true);
  },

  async dailyCard() {
    if (this.busy) return;
    this.setData({ menu: false, offerDailyCard: false });
    const existing = this.store.cardDay;
    if (existing?.date === dayKey()) {
      this.setData({ currentCard: existing });
      return;
    }
    try {
      this.cardCatalog = this.cardCatalog || (this.app.demo ? cards : await api.get('/cards'));
      if (!this.closed) this.setData({ cardColors: this.cardCatalog.colors });
    } catch (error) {
      notice(api.message(error));
    }
  },

  drawCard(event) {
    if (this.store.cardDay?.date === dayKey()) return this.dailyCard();
    const key = event.currentTarget.dataset.id;
    const pool = this.cardCatalog.cards.filter(item => item.c === key);
    const color = this.cardCatalog.colors.find(item => item.key === key);
    if (!pool.length || !color) return;
    const card = pool[Math.floor(Math.random() * pool.length)];
    const drawn = { ...card, color, date: dayKey(), persona: this.id };
    this.store.cardDay = drawn;
    this.append(makeMessage('card', card.t, { rainbow: drawn }));
    this.setData({ cardColors: [], currentCard: drawn });
    if (!this.app.demo) {
      api.post('/card', { p: this.id, id: card.id }).catch(() => notice('这张卡已保存在本机，暂未同步到记忆'));
      if (this.store.voice[this.id].auto) this.readCard();
    }
  },

  openCard(event) {
    const message = this.list().find(item => item.id === event.currentTarget.dataset.id);
    if (message?.rainbow) this.setData({ currentCard: message.rainbow });
  },

  readCard() {
    const card = this.data.currentCard;
    if (!card) return;
    const date = new Date();
    const lead = '今天是' + (date.getMonth() + 1) + '月' + date.getDate() + '日。';
    this.readAudio({ id: 'card-' + card.id, text: lead + card.t }, true, true);
  },

  closeCard() {
    this.setData({ cardColors: [], currentCard: null });
    if (String(this.data.playing).startsWith('card-')) this.stopAudio();
  },

  vote(event) {
    const { id, value } = event.currentTarget.dataset;
    const message = this.list().find(item => item.id === id);
    if (!message) return;
    const vote = Number(value);
    message.vote = vote === message.vote ? 0 : vote;
    this.app.save();
    this.render();
    if (!this.app.demo && message.tid) {
      api.post('/fb', { p: this.id, tid: message.tid, mid: message.id, v: message.vote }).catch(() => {});
    }
  },

  async fold() {
    let result = await api.post('/sync', {}).catch(() => null);
    if (result && result.busy) result = await api.post('/sync', {}).catch(() => null);
    return Boolean(result && !result.busy);
  },

  async finish() {
    if (this.closed || this.busy) return;
    this.setData({ menu: false, rating: 0, note: '', closingLine: '' });
    const messages = sessionMessages(this.list());
    const closing = messages.find(message => message.closing);
    this.setBusy(true);
    try {
      if (closing) this.setData({ closingLine: closing.text });
      else if (!this.app.demo && messages.some(message => message.role === 'user')) {
        const response = await api.post('/closing', {
          p: this.id, nick: this.app.state.profile.nick, history: history(this.list())
        });
        if (this.closed) return;
        if (response.text) {
          this.receive(response.text, false, { closing: true, tid: response.tid });
          this.setData({ closingLine: response.text });
        }
      }
    } catch (error) {
      if (!this.closed) notice('暂未生成收尾消息，仍可结束对话');
    } finally {
      if (!this.closed) this.setData({ endDialog: true });
      this.setBusy(false);
    }
  },

  rate(event) {
    this.setData({ rating: Number(event.currentTarget.dataset.value) });
  },

  editNote(event) {
    this.setData({ note: event.detail.value });
  },

  cancelEnd() {
    this.setData({ endDialog: false });
  },

  async submitEnd() {
    const { rating, note } = this.data;
    if (!rating || this.busy) return;
    const msgs = sessionMessages(this.list()).filter(message => ['user', 'assistant'].includes(message.role)).length;
    this.store.sessions.push({ persona: this.id, at: Date.now(), rating, note: note.trim(), msgs });
    this.append(makeMessage('divider', '本次对话已结束'));
    this.setData({ endDialog: false });
    this.setBusy(true);
    try {
      if (!this.app.demo) api.post('/event', { p: this.id, kind: 'rating', rating, note: note.trim(), msgs }).catch(() => {});
      if (this.dirty && !this.app.demo) {
        const folded = await this.fold();
        if (!this.closed && !folded) notice('本次记忆暂未整理，稍后刷新查看');
        this.dirty = !folded;
      }
    } finally {
      this.setBusy(false);
    }
  }
});
