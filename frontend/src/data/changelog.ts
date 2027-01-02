export interface ReleaseChange {
  type: 'feat' | 'improve' | 'fix';
  text: string;
}

export interface ReleaseEntry {
  version: string;
  date: string;
  title: string;
  changes: ReleaseChange[];
}

export const APP_VERSION = 'v1.16.2';

export const APP_RELEASES: ReleaseEntry[] = [
  {
    version: 'v1.16.2',
    date: '02 Jan 2027',
    title: 'Schedule Consecutive Work Streaks (> 6 Days) Alert',
    changes: [
      {
        type: 'feat',
        text: 'Added a dedicated orange Consecutive Work Streaks (> 6 days) alert banner on the Schedule page (Admin & SPV only), separated from the rose Short Rest Turnaround (< 9h) fatigue warning.',
      },
    ],
  },
  {
    version: 'v1.16.1',
    date: '02 Jan 2027',
    title: 'Dashboard No Jobdesk Column, Monthly Scoped Personal Requests & Label Polish',
    changes: [
      {
        type: 'feat',
        text: 'Added No Jobdesk column to Dashboard Jobdesk Allocation Today so on-duty personnel without a jobdesk are immediately visible alongside CT1/CT2/CT4.',
      },
      {
        type: 'fix',
        text: 'Scoped Personal Leave, Sick & Permit and Shift Swap & Shift Requests counts and history in Analytics / My Status strictly to the selected month instead of all-time totals.',
      },
      {
        type: 'improve',
        text: 'Renamed View Jobdesk to Jobdesk Detail, renamed Shift Change to Shift Request in Analytics Summary & Personal Status, placed month/year on its own line in Attendance & Holiday headers, and aligned Holidays & Holiday Work KPIs symmetrically.',
      },
    ],
  },
  {
    version: 'v1.16.0',
    date: '02 Jan 2027',
    title: 'Daily Pipeline Drag & Drop, Weekly Operations Overview & Dynamic UI Refinements',
    changes: [
      {
        type: 'feat',
        text: 'Added native HTML5 Drag & Drop in Daily Pipeline View across Schedule, Jobdesk, and Agents (Admin & SPV) with full business rule validation and Undo support.',
      },
      {
        type: 'feat',
        text: 'Added No Shift pipeline column in Schedule and No Jobdesk pipeline column in Jobdesk with dynamic 1-employee default height scaling across all three pipeline views.',
      },
      {
        type: 'feat',
        text: 'Added interactive Weekly Operations Overview chart (Shift, Jobdesk, Off & Leaves, Hub tabs with WoW delta and click-to-jump dates) on Operations Dashboard and made Jobdesk Allocation Today height fully dynamic.',
      },
      {
        type: 'improve',
        text: 'Replaced Dark/Light mode icon with an animated Sun/Moon toggle switch, reordered & spaced sidebar footer controls, made Jobdesk Master task descriptions auto-grow, and fixed long text wrapping in Jobdesk Details.',
      },
    ],
  },
  {
    version: 'v1.15.1',
    date: '31 Dec 2026',
    title: 'Global Borderless Tonal UI, Calendar Schedule Sync & Mobile PWA Hard Refresh',
    changes: [
      {
        type: 'fix',
        text: 'Fixed Refresh Access on mobile PWA (iOS/Android standalone) by clearing CacheStorage, updating the Service Worker, and reloading with a cache-busting URL.',
      },
      {
        type: 'fix',
        text: 'Synced Requests & Leaves Calendar with manual Schedule overrides so dates changed manually in Schedule no longer display stale leave/request badges.',
      },
      {
        type: 'improve',
        text: 'Applied global borderless tonal-surface styling, restricted Schedule Fatigue Warning to Admin/SPV only, adjusted Analytics consecutive workday threshold to > 6 days, updated My Status labels/calendar icon background, and compacted the Dashboard date picker width.',
      },
    ],
  },
  {
    version: 'v1.15.0',
    date: '30 Dec 2026',
    title: 'Analytics Advanced Insights, Smart Roster Helpers, Live Workspace Optimization & Zero-Error TypeScript',
    changes: [
      {
        type: 'feat',
        text: 'Added Analytics Summary insights: Shift Fairness & Workload Balance, Fatigue & Consecutive Workdays tracker, Weekday × Shift Coverage Heatmap, Jobdesk Rotation & Concentration, Request & Leave Patterns, Month-over-Month KPI delta, and Print / Save PDF.',
      },
      {
        type: 'feat',
        text: 'Added Copy Previous Week button (Weekly view) and automatic Fatigue / Clopening (< 9h rest) warning banner in Shift Schedule.',
      },
      {
        type: 'improve',
        text: 'Optimized Live Workspace performance (isolated 1s WITA clock to prevent 60x/min canvas re-renders, capped pixel-art FPS to 25/20 FPS), added WITA day/evening/night window lighting for Badung & Denpasar, Shift Handover countdown, Jobdesk highlight filter, dark-mode bottom cards, borderless clean frames, and removed scroll-wheel zoom.',
      },
      {
        type: 'fix',
        text: 'Added global ErrorBoundary, PWA Update notification banner, CMS-styled ConfirmDialog, safe localStorage helper, and resolved all remaining TypeScript errors (0 errors across the entire frontend).',
      },
    ],
  },
  {
    version: 'v1.14.7',
    date: '30 Dec 2026',
    title: 'Modular Operations Dashboard, Cross-Filtering & Server Summary API',
    changes: [
      {
        type: 'feat',
        text: 'Added server-side GET /api/dashboard/summary endpoint with 60s background polling, Pending Approvals banner for Admin/SPV, and "Your Shift Today" banner for Employees.',
      },
      {
        type: 'improve',
        text: 'Refactored Dashboard into strictly-typed modular components with cross-filtering from Hub KPI cards and Shift Distribution into both Jobdesk Allocation and Personnel Directory.',
      },
      {
        type: 'improve',
        text: 'Redesigned Jobdesk Allocation Today with compact full-color cards (avatar, name, and plain Shift • Hub text) capped at 3 visible rows with scroll, and simplified the assignment detail modal.',
      },
    ],
  },
  {
    version: 'v1.14.6',
    date: '29 Dec 2026',
    title: 'Stacked Column Chart for Analytics Summary Schedule',
    changes: [
      {
        type: 'improve',
        text: 'Converted the Analytics Summary Schedule visualization into a Stacked Column Chart with rounded top/bottom column caps, 2-day X-axis labels, interactive hover totals, and clickable shift legend filters.',
      },
    ],
  },
  {
    version: 'v1.14.5',
    date: '29 Dec 2026',
    title: 'Top-Right Profile Menu, Analytics Summary Charts & Role Audit Logging',
    changes: [
      {
        type: 'feat',
        text: 'Added Most Employee Requests & Leaves horizontal stacked bar chart in Analytics Summary to rank employees by Shift Change, Shift Swap, Leave, Sick, and Permit counts.',
      },
      {
        type: 'improve',
        text: 'Moved the user profile menu to the top-right header, removed sidebar divider lines and outer frame borders, scaled root UI view to 90%, and kept Dashboard header controls on a single desktop row.',
      },
      {
        type: 'improve',
        text: 'Redesigned the Analytics Summary Schedule chart with smooth curved lines, 2-day X-axis intervals, overlap separation for identical values, and added period descriptions to Jobdesk & Agents charts.',
      },
      {
        type: 'fix',
        text: 'Preserved CMS-managed user roles during SSO sync/verification, added ROLE_CHANGE activity audit logging across all role update paths, and fixed the dark-mode hover style on the Schedule Today button.',
      },
    ],
  },
  {
    version: 'v1.14.4',
    date: '29 Dec 2026',
    title: 'Full English UI Localization & Custom White Sidebar Theme Icons',
    changes: [
      {
        type: 'improve',
        text: 'Translated all user-facing frontend UI text (buttons, statuses, filters, search inputs, modals, calendars, analytics, and empty states) to English across all pages while preserving shift, jobdesk, and hub codes.',
      },
      {
        type: 'improve',
        text: 'Replaced "Staf" labels with "Employees" on the Dashboard Shift Distribution cards for consistent terminology.',
      },
      {
        type: 'improve',
        text: 'Updated the sidebar Light/Dark mode toggle with custom white-rendered icons for better visibility.',
      },
    ],
  },
  {
    version: 'v1.14.3',
    date: '27 Des 2026',
    title: 'Auto Day Off pada Hari Minggu & Hari Besar di Daily Schedule & Dashboard',
    changes: [
      {
        type: 'fix',
        text: 'Karyawan aktif yang belum memiliki jadwal eksplisit pada hari Minggu atau Hari Besar kini otomatis tampil pada kolom Day Off (OFF) di Daily Schedule serta ikut terhitung pada KPI & direktori roster Dashboard.',
      },
    ],
  },
  {
    version: 'v1.14.2',
    date: '26 Des 2026',
    title: 'Refresh Access di Menu Profil & Gradasi Grafik Schedule Summary',
    changes: [
      {
        type: 'feat',
        text: 'Menambahkan tombol Refresh Access di menu profil sidebar untuk menyinkronkan ulang hak akses dan memuat ulang halaman tanpa perlu logout.',
      },
      {
        type: 'improve',
        text: 'Mempertinggi grafik Schedule pada Analytics Summary dengan jarak sumbu Y per 1 angka serta menambahkan warna background gradasi di setiap garis shift.',
      },
    ],
  },
  {
    version: 'v1.14.1',
    date: '26 Des 2026',
    title: 'Penyegaran Tampilan Grafik Garis Schedule di Analytics Summary',
    changes: [
      {
        type: 'improve',
        text: 'Memperbarui grafik garis Schedule pada Analytics Summary menjadi garis lurus bersih tanpa area fill & titik statis, grid horizontal solid tipis, serta legenda minimalis di kanan bawah.',
      },
    ],
  },
  {
    version: 'v1.14.0',
    date: '23 Des 2026',
    title: 'Background Web Push Notification (iOS PWA, Android & Desktop)',
    changes: [
      {
        type: 'feat',
        text: 'Menambahkan dukungan Web Push (Service Worker + VAPID) sehingga notifikasi Pengumuman, Request Shift, dan Leave tetap masuk ke iPhone (Home Screen Web App iOS 16.4+), Android, dan browser Laptop meskipun aplikasi/tab ditutup.',
      },
      {
        type: 'feat',
        text: 'Menambahkan endpoint manajemen Push Subscription (/api/push/vapid-public-key, /api/push/subscribe, /api/push/unsubscribe) dengan auto-generate kunci VAPID dan pembersihan otomatis subscription kadaluarsa.',
      },
    ],
  },
  {
    version: 'v1.13.3',
    date: '23 Des 2026',
    title: 'IP Publik Klien Login, Efek Grafik KDE Schedule & Penanda Hari Penting',
    changes: [
      {
        type: 'fix',
        text: 'Menambahkan deteksi IP publik perangkat dari sisi browser saat login (Password & SSO) sebagai fallback ketika server hanya menerima IP lokal/private (mis. 172.x).',
      },
      {
        type: 'improve',
        text: 'Menghilangkan titik statis pada grafik Schedule di Analytics Summary dan menerapkan area transparan merata ala KDE plot.',
      },
      {
        type: 'feat',
        text: 'Menambahkan penanda Hari Penting (highlight & badge amber) di tab Analytics → Schedule (Card View, List View, dan ekspor CSV).',
      },
    ],
  },
  {
    version: 'v1.13.2',
    date: '23 Des 2026',
    title: 'Grafik Interaktif Analytics Summary, Custom Date & Ikon Home Screen iOS',
    changes: [
      {
        type: 'feat',
        text: 'Menambahkan filter Custom Date (dengan ModernDatePicker & preset 7D / 14D / 30D) serta tiga grafik interaktif di tab Analytics Summary: grafik garis kurva halus Schedule (full width dengan legend total & Day Off/Cuti/Ijin/Sakit), grafik bulat Jobdesk, dan grafik batang + progress bar Agents.',
      },
      {
        type: 'improve',
        text: 'Menyesuaikan label tab Analytics (Employees, Schedule, Summary), ikon judul grafik sesuai sidebar, serta tombol Today pada kalender Requests & Leaves.',
      },
      {
        type: 'fix',
        text: 'Menambahkan apple-touch-icon.png (180×180), icon-512.png, dan manifest.webmanifest agar logo CMS tampil saat Add to Home Screen di iPhone/iOS.',
      },
    ],
  },
  {
    version: 'v1.13.1',
    date: '23 Des 2026',
    title: 'Layout Label Weekly, Session 1 Minggu, IP Publik Login, Fix Backup & Surface UI',
    changes: [
      {
        type: 'improve',
        text: 'Memperbarui layout label Weekly View di halaman Jobdesk dan Agents dengan kode tebal di atas serta shift · lokasi Hub di bawah, dan mengganti garis border netral dengan perbedaan warna surface halus (tetap mempertahankan border grid dan slot kosong).',
      },
      {
        type: 'improve',
        text: 'Memperpanjang durasi session login menjadi 1 minggu (7 hari) pada backend JWT dan frontend.',
      },
      {
        type: 'fix',
        text: 'Memperbaiki pencatatan IP riwayat login di Account Profile agar merekam IP publik perangkat (bukan IP proxy/server CMS) dan membatasi tampilan menjadi 10 riwayat terakhir.',
      },
      {
        type: 'fix',
        text: 'Memperbaiki backup Google Sheets untuk tab Master_Karyawan agar tidak gagal saat perbedaan jumlah kolom dengan Apps Script serta menormalkan panjang kolom di template Apps Script.',
      },
    ],
  },
  {
    version: 'v1.13.0',
    date: '22 Des 2026',
    title: 'Undo Deployment, Replace Bulk Deploy & Keseragaman Weekly View',
    changes: [
      {
        type: 'feat',
        text: 'Menambahkan fitur Undo deployment (tombol Undo + shortcut Ctrl+Z / ⌘Z) di halaman Schedule, Jobdesk, dan Agents untuk membatalkan aksi tambah, ubah, hapus, Bulk Deploy, dan Copy Schedule secara instan.',
      },
      {
        type: 'feat',
        text: 'Bulk Deploy di Schedule kini dapat menimpa (replace) jadwal shift yang sudah terisi dengan banner peringatan di modal dan notifikasi toast peringatan seperti assignment biasa.',
      },
      {
        type: 'improve',
        text: 'Menyamakan ukuran kotak/border kode serta lebar kolom hari pada Weekly View halaman Jobdesk dan Agents agar konsisten dengan halaman Schedule.',
      },
    ],
  },
  {
    version: 'v1.12.2',
    date: '21 Des 2026',
    title: 'Tampilan Kolom Nama Ringkas di Weekly & Monthly',
    changes: [
      {
        type: 'improve',
        text: 'Menghilangkan avatar lingkaran di kolom nama karyawan pada tampilan Weekly & Monthly (Schedule, Jobdesk, dan Agents) agar tabel lebih ringkas dan fokus pada teks nama.',
      },
    ],
  },
  {
    version: 'v1.12.1',
    date: '21 Des 2026',
    title: 'Redesign Layout Card View, Grid 5 Kolom Schedule & Lebar Kolom Monthly',
    changes: [
      {
        type: 'improve',
        text: 'Redesign layout Card View pada Dashboard, Schedule, Jobdesk, dan Agent dengan avatar bulat di kiri dan 3 baris info di kanan (Nama, ID · Shift, Jobdesk · Lokasi Hub) sambil mempertahankan warna background masing-masing kategori.',
      },
      {
        type: 'improve',
        text: 'Mengubah grid kode shift Daily Schedule menjadi 5 kolom per baris (5 shift kerja di baris pertama, OFF/Cuti/Ijin/Sakit di baris kedua).',
      },
      {
        type: 'improve',
        text: 'Menyamakan lebar kolom nama karyawan pada Monthly View Jobdesk dan Agent dengan Schedule (210–260px) beserta avatar warna profil tetap.',
      },
    ],
  },
  {
    version: 'v1.12.0',
    date: '21 Des 2026',
    title: 'Warna Profil Tetap Karyawan & Integrasi Lintas Halaman',
    changes: [
      {
        type: 'feat',
        text: 'Warna profil setiap karyawan (avatar_color) kini ditetapkan secara permanen di database PostgreSQL dengan auto-migration & backfill otomatis sehingga tidak berubah saat ada karyawan baru atau dihapus.',
      },
      {
        type: 'feat',
        text: 'Menambahkan pemilih Warna Profil (24 swatch + preview) di modal Tambah/Edit Employee serta kolom Warna Profil pada Backup & Restore Google Sheets.',
      },
      {
        type: 'improve',
        text: 'Integrasi avatar warna profil tetap ke seluruh halaman: Dashboard, My Status, Schedule, Jobdesk, Agents, Requests & Leaves, Analytics, Profile, User Accounts, Employees, dan Sidebar dengan pencocokan multi-key.',
      },
    ],
  },
  {
    version: 'v1.11.2',
    date: '21 Des 2026',
    title: 'Penyederhanaan Pilihan Shift pada Request Shift',
    changes: [
      {
        type: 'improve',
        text: 'Menghilangkan opsi Leave (Cuti), Permit (Ijin), dan Sick (Sakit) dari dropdown Request Shift di tab Shift & Roster Changes serta validasi POST /requests agar hanya menyisakan shift kerja dan Off Day (OFF). Pengajuan cuti, izin, dan sakit diarahkan ke tab Time Off & Leaves.',
      },
    ],
  },
  {
    version: 'v1.11.1',
    date: '21 Des 2026',
    title: 'Notification Device Aktif Secara Default',
    changes: [
      {
        type: 'improve',
        text: 'Fitur Notification Device kini aktif (ON) secara default saat pertama kali login dengan permintaan izin notifikasi browser otomatis sekali per sesi dan fallback toast in-app + suara.',
      },
    ],
  },
  {
    version: 'v1.11.0',
    date: '20 Des 2026',
    title: 'Kalender Requests & Leaves, Backup & Restore 2 Tahun, Avatar Unik & Riwayat Login',
    changes: [
      {
        type: 'feat',
        text: 'Halaman Calendar (tampilan Per Bulan & 1 Tahun) pada Requests & Leaves dengan avatar stack khusus pengajuan Approved, penanda Hari Minggu, Hari Libur Nasional, Hari Penting, dan kontras mode dark yang lebih terang.',
      },
      {
        type: 'feat',
        text: 'Halaman khusus Backup & Restore di menu System (memindahkan tombol Auto-Backup dari Schedule) dengan sinkronisasi 9 tab penting Google Sheets, fitur Restore ke PostgreSQL, serta retensi otomatis maksimal 2 tahun untuk Database dan Sheet (Master Data tetap permanen).',
      },
      {
        type: 'feat',
        text: 'Warna avatar unik per karyawan di seluruh halaman dan daftar Riwayat Login (20 terakhir) di menu Profile.',
      },
      {
        type: 'fix',
        text: 'Perbaikan layout kotak pencarian User Accounts pada tampilan mobile agar tidak keluar dari frame.',
      },
    ],
  },
  {
    version: 'v1.10.0',
    date: '19 Des 2026',
    title: 'Rentang Start & End Date Request Shift dan Hardening Keamanan',
    changes: [
      {
        type: 'feat',
        text: 'Menambahkan pilihan Start Date & End Date pada pengajuan Request Shift (seperti Time Off & Leaves), lengkap dengan preview jadwal multi-hari, approval otomatis, dan rollback Need Review.',
      },
      {
        type: 'improve',
        text: 'Hardening keamanan backend: validasi kepemilikan request/cuti, rate limiting login & register, revoke JWT otomatis (token_version), Docker non-root, tuning pool PostgreSQL, dan ETag 304 pada /sync/pull.',
      },
    ],
  },
  {
    version: 'v1.9.0',
    date: '18 Des 2026',
    title: 'API Manager (Read & Write), Grup System & List View Analytics',
    changes: [
      {
        type: 'feat',
        text: 'Menambahkan grup System di Sidebar dengan halaman API Manager (/system/api-keys) untuk generate, nonaktifkan, dan cabut API Key (Read Only maupun Read & Write) berbasis header X-API-Key.',
      },
      {
        type: 'feat',
        text: 'Menambahkan pilihan tampilan Card View & List View pada Analytics tab Karyawan dan Shifting Harian, serta perbaikan filter Hub Denpasar pada tab Karyawan.',
      },
      {
        type: 'improve',
        text: 'Penambahan badge angka request belum di-ACC, urutan kode shift di Manual Assignment, dan penghapusan akun default @ctso.net.',
      },
    ],
  },
  {
    version: 'v1.8.0',
    date: '18 Des 2026',
    title: 'Notifikasi Popup Device Tepat Sasaran & Broadcast Pengumuman',
    changes: [
      {
        type: 'feat',
        text: 'Notifikasi popup device (Browser Notification) dengan toggle ON/OFF di menu profil Sidebar, tanpa menambah beban request ke server.',
      },
      {
        type: 'improve',
        text: 'Notifikasi request, tukar shift, dan cuti/izin hanya dikirim ke employee pemohon dan rekan yang diajak tukar shift (Admin & SPV tetap melalui Telegram).',
      },
      {
        type: 'improve',
        text: 'Pengumuman baru otomatis di-broadcast sebagai notifikasi popup ke semua pengguna.',
      },
    ],
  },
  {
    version: 'v1.7.0',
    date: '18 Des 2026',
    title: 'Multi-Select Bulk Approve (Requests & Leaves + Pending Akun)',
    changes: [
      {
        type: 'feat',
        text: 'Menambahkan fitur centang banyak (Select & Pilih Semua Pending) untuk menyetujui beberapa pengajuan Shift Request dan Cuti/Izin sekaligus di halaman Requests & Leaves.',
      },
      {
        type: 'feat',
        text: 'Menambahkan fitur centang banyak untuk ACC beberapa registrasi akun karyawan pending sekaligus di halaman User & Role Accounts.',
      },
    ],
  },
  {
    version: 'v1.6.0',
    date: '17 Des 2026',
    title: 'Role & Permission Matrix, Seri Versi & Modal Login',
    changes: [
      {
        type: 'feat',
        text: 'Redesign Role & Permissions dengan kontrol akses per halaman (No Access, View, Edit) dan urutan role Employee (Staff), Supervisor (SPV), Administrator.',
      },
      {
        type: 'feat',
        text: 'Penambahan seri versi aplikasi dan halaman What\'s New untuk memantau riwayat pembaruan sistem.',
      },
      {
        type: 'improve',
        text: 'Menghapus halaman Login terpisah dan gambar background; tombol Masuk di Live Workspace kini membuka modal form Login & Daftar Akun secara langsung.',
      },
    ],
  },
  {
    version: 'v1.5.0',
    date: '17 Des 2026',
    title: 'Registrasi Lengkap, Urutan Dashboard & Popup Hari Penting',
    changes: [
      {
        type: 'feat',
        text: 'Form registrasi akun kini mencakup ID Employee, Nama Panggilan, Gender, dan Agama dengan default Level Training dan Role Employee.',
      },
      {
        type: 'feat',
        text: 'Employee dapat mengklik tanggal Hari Besar dan Hari Penting di Schedule, Jobdesk, dan Agents untuk melihat catatan detail.',
      },
      {
        type: 'improve',
        text: 'Pengurutan otomatis Jobdesk Allocation Today & Distribusi Shift di Dashboard (Pagi 7 → Pagi 8 → Siang → Sore → Malam → Ijin → Sakit → Cuti → OFF) serta urutan abjad pada User & Role Accounts.',
      },
      {
        type: 'improve',
        text: 'Halaman utama diarahkan langsung ke Dashboard; notifikasi toast kini selalu tampil di atas modal tanpa badge status/CTSO Hub.',
      },
    ],
  },
  {
    version: 'v1.4.0',
    date: '16 Des 2026',
    title: 'Sinkronisasi Hapus Akun, Hari Besar vs Hari Penting & Kunci Profil',
    changes: [
      {
        type: 'feat',
        text: 'Aturan hapus dua arah: menghapus data Employee otomatis menghapus User Account terkait, begitu pula sebaliknya.',
      },
      {
        type: 'feat',
        text: 'Pemisahan penanda Hari Besar (Day Off) dan Hari Penting di Schedule serta tampilannya di My Status, Jobdesk, dan Agents.',
      },
      {
        type: 'improve',
        text: 'Menghapus kolom Nomor Telepon dari seluruh sistem dan mengunci pengeditan profil mandiri agar hanya dapat diubah Admin di menu Employees.',
      },
    ],
  },
  {
    version: 'v1.3.0',
    date: '15 Des 2026',
    title: 'Need Review Requests, Paginasi & Activity Log Agents',
    changes: [
      {
        type: 'feat',
        text: 'Menambahkan aksi Need Review (Cancel Approve) untuk mengembalikan status request/cuti ke Pending sekaligus rollback jadwal terkait.',
      },
      {
        type: 'improve',
        text: 'Item Pending pada Requests & Leaves dipin ke bagian atas dengan paginasi 50 baris per halaman.',
      },
      {
        type: 'improve',
        text: 'Pencatatan log untuk perubahan Agent dan penyeragaman format waktu Activity Log menjadi YYYY-MM-DD, HH:mm:ss (WITA).',
      },
    ],
  },
  {
    version: 'v1.2.0',
    date: '14 Des 2026',
    title: 'Live Workspace Real-Time, Peringatan Jumat & Ubah Sandi Mandiri',
    changes: [
      {
        type: 'fix',
        text: 'Live Workspace publik kini memuat data roster asli dari database tanpa fallback data dummy.',
      },
      {
        type: 'fix',
        text: 'Perbaikan fitur ganti kata sandi mandiri di halaman Account Profile agar tersimpan langsung ke backend.',
      },
      {
        type: 'improve',
        text: 'Pembaruan format Peringatan Hari Jumat shift Siang (Midday) dan penggunaan warna master shift asli di seluruh tampilan.',
      },
    ],
  },
  {
    version: 'v1.1.0',
    date: '13 Des 2026',
    title: 'GX CPE Design System & Badge Notifikasi Sidebar',
    changes: [
      {
        type: 'feat',
        text: 'Penerapan tema GX CPE (Light & Dark Mode) dengan bubble badge notifikasi per menu di Sidebar.',
      },
      {
        type: 'feat',
        text: 'Pembukaan izin Cancel & Delete mandiri untuk Employee pada halaman Requests & Leaves.',
      },
    ],
  },
];
