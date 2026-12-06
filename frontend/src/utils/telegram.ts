// Telegram Alert Notification Helper for CTSO Management System
// Format 2: Emoji Minimalis & Quick-Scan
import { apiClient } from '../api/client';

export interface TelegramConfig {
  enabled: boolean;
  botToken: string;
  chatId: string;
  chatName?: string;
}

const STORAGE_KEY = 'ctso_cms_telegram_config';

export const getTelegramConfig = (): TelegramConfig => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.warn('Failed to read Telegram config from storage', e);
  }
  return {
    enabled: false,
    botToken: '',
    chatId: '',
    chatName: ''
  };
};

export const saveTelegramConfig = (config: TelegramConfig) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch (e) {
    console.warn('Failed to save Telegram config to storage', e);
  }
};

export interface TelegramAlertData {
  nama: string;
  waktu: string;
  jenis: string;
  detail: string;
  date: string;
  hub?: string;
}

export const getTelegramRequestEmoji = (jenis: string): string => {
  const j = (jenis || '').toLowerCase();
  if (j.includes('tukar') || j.includes('swap') || j.includes('exchange')) return '🔄';
  if (j.includes('ganti shift') || j.includes('change shift') || j.includes('request shift')) return '🕒';
  if (j.includes('sakit')) return '🤒';
  if (j.includes('cuti')) return '🏖️';
  if (j.includes('izin') || j.includes('ijin')) return '📝';
  return '📌';
};

export const buildTelegramMessage = (data: TelegramAlertData): string => {
  const emoji = getTelegramRequestEmoji(data.jenis);
  const cleanName = (data.nama || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || data.nama;
  return (
    `${emoji} <b>${data.jenis}</b>\n\n` +
    `Pemohon : <code>${cleanName}</code>\n` +
    `Tanggal : <code>${data.date}</code>`
  );
};

export const sendTelegramAlert = async (
  data: TelegramAlertData,
  customConfig?: TelegramConfig
): Promise<{ success: boolean; message?: string }> => {
  const messageText = buildTelegramMessage(data);

  // Case A: Explicit test config provided from Admin/SPV settings modal
  if (customConfig) {
    const token = customConfig.botToken.trim();
    const chatId = customConfig.chatId.trim();
    if (!customConfig.enabled) {
      return { success: false, message: 'Notifikasi Telegram dinonaktifkan.' };
    }
    if (!token || !chatId) {
      return { success: false, message: 'Bot Token atau Chat ID belum dikonfigurasi.' };
    }

    try {
      const backendRes = await apiClient.post<any>('/telegram/send', {
        botToken: token,
        chatId,
        text: messageText
      });
      if (backendRes.success && backendRes.data?.success) {
        return { success: true, message: 'Notifikasi berhasil dikirim via server.' };
      }
    } catch {
      // Fallback to direct Telegram API fetch below
    }

    try {
      const telegramApiUrl = `https://api.telegram.org/bot${token}/sendMessage`;
      const res = await fetch(telegramApiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: messageText,
          parse_mode: 'HTML'
        })
      });
      const json = await res.json();
      if (json.ok) {
        return { success: true, message: 'Notifikasi berhasil dikirim ke Telegram.' };
      }
      return { success: false, message: json.description || 'Gagal mengirim pesan Telegram.' };
    } catch (err: any) {
      return { success: false, message: err.message || 'Gagal menghubungi Telegram API.' };
    }
  }

  // Case B: Normal submission by ANY logged-in user (Admin / SPV / ALL Employee accounts)
  // Always try authenticated backend /telegram/send first because Telegram credentials live in PostgreSQL.
  const localConfig = getTelegramConfig();
  const localToken = localConfig.enabled ? localConfig.botToken.trim() : '';
  const localChatId = localConfig.enabled ? localConfig.chatId.trim() : '';

  try {
    const backendRes = await apiClient.post<any>('/telegram/send', {
      botToken: localToken,
      chatId: localChatId,
      text: messageText
    });

    if (backendRes.success && backendRes.data?.success) {
      return { success: true, message: 'Notifikasi berhasil dikirim via server.' };
    }

    if (backendRes.success && backendRes.data && backendRes.data.success === false) {
      if (!(localToken && localChatId)) {
        return { success: false, message: backendRes.data.error || 'Notifikasi Telegram dinonaktifkan.' };
      }
    }
  } catch {
    // Fallback to direct fetch only if local config exists
  }

  // Fallback for offline/serverless local mode when Admin/SPV has full local config
  if (!localConfig.enabled || !localToken || !localChatId) {
    return { success: false, message: 'Notifikasi Telegram dinonaktifkan atau belum dikonfigurasi.' };
  }

  try {
    const telegramApiUrl = `https://api.telegram.org/bot${localToken}/sendMessage`;
    const res = await fetch(telegramApiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: localChatId,
        text: messageText,
        parse_mode: 'HTML'
      })
    });

    const json = await res.json();
    if (json.ok) {
      return { success: true, message: 'Notifikasi berhasil dikirim ke Telegram.' };
    }
    return { success: false, message: json.description || 'Gagal mengirim pesan Telegram.' };
  } catch (err: any) {
    return { success: false, message: err.message || 'Gagal menghubungi Telegram API.' };
  }
};
