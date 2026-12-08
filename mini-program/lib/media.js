function invoke(method, options = {}) {
  return new Promise((success, fail) => method({ ...options, success, fail }));
}

async function imageData(path, maxSide, quality) {
  const info = await invoke(wx.getImageInfo, { src: path });
  const scale = Math.min(1, maxSide / Math.max(info.width, info.height));
  const compressed = await invoke(wx.compressImage, {
    src: path, quality,
    compressedWidth: Math.max(1, Math.round(info.width * scale)),
    compressedHeight: Math.max(1, Math.round(info.height * scale))
  });
  const fs = wx.getFileSystemManager();
  const result = await invoke(fs.readFile.bind(fs), { filePath: compressed.tempFilePath });
  const bytes = new Uint8Array(result.data);
  const mime = bytes[0] === 255 && bytes[1] === 216 ? 'jpeg' :
    bytes[0] === 137 && bytes[1] === 80 ? 'png' :
    bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70 ? 'webp' : '';
  if (!mime || bytes.length > 3000000) throw new Error('图片太大或格式暂不支持');
  return { data: result.data, mime };
}

async function thumbnail(path, id) {
  const { data, mime } = await imageData(path, 480, 65);
  const filePath = wx.env.USER_DATA_PATH + '/mylife-photo-' + id + '.' + mime;
  const fs = wx.getFileSystemManager();
  await invoke(fs.writeFile.bind(fs), { filePath, data });
  return filePath;
}

async function readPicture(path) {
  const { data, mime } = await imageData(path, 2400, 85);
  return 'data:image/' + mime + ';base64,' + wx.arrayBufferToBase64(data);
}

function removePicture(filePath) {
  if (filePath && filePath.startsWith(wx.env?.USER_DATA_PATH + '/mylife-photo-')) {
    wx.getFileSystemManager().unlink({ filePath, fail() {} });
  }
}

let recorder;
let active;

function startRecording(onStart, onStop, onError) {
  if (active) throw new Error('上一段语音仍在处理');
  if (!recorder) {
    recorder = wx.getRecorderManager();
    recorder.onStart(() => {
      if (!active) return;
      active.started = true;
      if (active.released) recorder.stop();
      else active.onStart();
    });
    recorder.onStop(result => {
      const capture = active;
      active = null;
      if (capture) capture.onStop(result, capture.canceled);
    });
    recorder.onError(error => {
      const capture = active;
      active = null;
      if (capture) capture.onError(error);
    });
  }
  const capture = { onStart, onStop, onError };
  active = capture;
  try {
    recorder.start({ duration: 60000, sampleRate: 16000, numberOfChannels: 1, encodeBitRate: 48000, format: 'wav' });
  } catch (error) {
    active = null;
    throw error;
  }
  return (canceled = false) => {
    if (active !== capture) return;
    capture.canceled = capture.canceled || canceled;
    if (capture.released) return;
    capture.released = true;
    if (capture.started) recorder.stop();
  };
}

module.exports = { invoke, readPicture, removePicture, startRecording, thumbnail };
