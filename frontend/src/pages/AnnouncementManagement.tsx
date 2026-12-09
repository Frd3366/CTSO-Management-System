import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/common/Modal';
import { ModernDatePicker } from '../components/common/ModernDatePicker';
import { getTodayIso } from '../utils/dateUtils';
import { AnnouncementItem } from '../types';
import {
  Megaphone,
  Plus,
  Edit2,
  Trash2,
  Globe,
  EyeOff
} from 'lucide-react';

export const AnnouncementManagement: React.FC = () => {
  const { announcements, currentUser, addAnnouncement, updateAnnouncement, deleteAnnouncement } = useAuth();
  const { showToast } = useToast();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [formTitle, setFormTitle] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formPublishDate, setFormPublishDate] = useState(() => getTodayIso());
  const [formTargetType, setFormTargetType] = useState<'all' | 'team'>('all');
  const [formStatus, setFormStatus] = useState<'Draft' | 'Published'>('Published');

  const canManage = currentUser?.role === 'Admin' || currentUser?.role === 'SPV';

  const handleOpenAdd = () => {
    setEditingId(null);
    setFormTitle('');
    setFormContent('');
    setFormPublishDate(getTodayIso());
    setFormTargetType('all');
    setFormStatus('Published');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (ann: AnnouncementItem) => {
    setEditingId(ann.id);
    setFormTitle(ann.title);
    setFormContent(ann.content);
    setFormPublishDate(ann.publishDate);
    setFormTargetType(ann.targetType);
    setFormStatus(ann.status === 'Published' ? 'Published' : 'Draft');
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingId) {
      updateAnnouncement(editingId, {
        title: formTitle,
        content: formContent,
        publishDate: formPublishDate,
        targetType: formTargetType,
        status: formStatus
      });
      showToast('Pengumuman berhasil diperbarui.', 'success');
    } else {
      addAnnouncement({
        title: formTitle,
        content: formContent,
        publishDate: formPublishDate,
        targetType: formTargetType,
        targetTeamIds: [],
        status: formStatus
      });
      showToast(
        formStatus === 'Published' ? 'Pengumuman operasional berhasil dipublish.' : 'Pengumuman disimpan sebagai unpublished.',
        'success'
      );
    }
    setIsModalOpen(false);
  };

  const handleTogglePublish = (ann: AnnouncementItem) => {
    const nextStatus = ann.status === 'Published' ? 'Draft' : 'Published';
    updateAnnouncement(ann.id, { status: nextStatus });
    showToast(
      nextStatus === 'Published' ? 'Pengumuman berhasil di-publish.' : 'Pengumuman di-unpublish.',
      'success'
    );
  };

  const handleDelete = (ann: AnnouncementItem) => {
    if (!window.confirm(`Hapus pengumuman "${ann.title}" secara permanen?`)) return;
    deleteAnnouncement(ann.id);
    showToast('Pengumuman berhasil dihapus.', 'info');
  };

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-black text-[#111111] dark:text-[#F2F4F7] tracking-tight">
              Announcements
            </h1>
          </div>
          <p className="text-xs text-[#647084] dark:text-gray-400 mt-1">
            Broadcast operational bulletins, network maintenance alerts, and team updates.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={handleOpenAdd}
            className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Create Announcement</span>
          </button>
        )}
      </div>

      {/* Announcements Feed */}
      <div className="space-y-3.5">
        {announcements.length === 0 ? (
          <div className="p-10 text-center rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#18181A] text-slate-500 dark:text-slate-400">
            <Megaphone className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-xs font-semibold">Belum ada pengumuman operasional.</p>
          </div>
        ) : (
          announcements.map((ann) => {
            const isPublished = ann.status === 'Published';
            return (
              <div
                key={ann.id}
                className={`p-4 sm:p-5 rounded-2xl border bg-white dark:bg-[#18181A] border-slate-200/90 dark:border-white/10 shadow-xs space-y-3 transition-all ${
                  !isPublished ? 'opacity-80' : ''
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-white/10 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/10">
                      <Megaphone className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{ann.title}</h3>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                        <span>Oleh: <strong className="text-slate-700 dark:text-slate-300">{ann.authorName}</strong></span>
                        <span>&bull;</span>
                        <span>Tanggal: {ann.publishDate || (ann.createdAt ? String(ann.createdAt).slice(0, 10) : '-')}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center flex-wrap gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        isPublished
                          ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/40'
                          : 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40'
                      }`}
                    >
                      {isPublished && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      )}
                      {isPublished ? 'Published' : 'Unpublished'}
                    </span>

                    {canManage && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleTogglePublish(ann)}
                          aria-label={isPublished ? 'Unpublish pengumuman' : 'Publish pengumuman'}
                          title={isPublished ? 'Unpublish pengumuman' : 'Publish pengumuman'}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            isPublished
                              ? 'text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-500/15'
                              : 'text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/15'
                          }`}
                        >
                          {isPublished ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Globe className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenEdit(ann)}
                          aria-label="Edit pengumuman"
                          title="Edit pengumuman"
                          className="p-1.5 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDelete(ann)}
                          aria-label="Hapus pengumuman"
                          title="Hapus pengumuman"
                          className="p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/15 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {ann.content}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingId ? 'Edit Pengumuman' : 'Buat Pengumuman Baru'}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Judul Pengumuman</label>
            <input
              type="text"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="cth: Pemeliharaan Link FO Sunset Road Badung"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-xs font-bold text-slate-900 dark:text-white"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Isi Pesan / Instruksi Operasional</label>
            <textarea
              rows={4}
              value={formContent}
              onChange={(e) => setFormContent(e.target.value)}
              placeholder="Tuliskan detail teknis, waktu pengerjaan, dan dampaknya pada shift..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-xs text-slate-900 dark:text-white"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <ModernDatePicker
              label="Tanggal Publikasi"
              value={formPublishDate}
              onChange={setFormPublishDate}
              required
            />

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Status Publikasi</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as 'Published' | 'Draft')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white font-semibold"
              >
                <option value="Published">Published (Disiarkan Sekarang)</option>
                <option value="Draft">Unpublished (Simpan sebagai Draft)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold shadow-sm"
            >
              Simpan & Siarkan
            </button>
          </div>
        </form>
      </Modal>

    </div>
  );
};
