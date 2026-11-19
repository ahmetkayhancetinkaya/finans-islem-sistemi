/**
 * İstek akışı panelindeki adımların açıklamaları.
 *
 * Katman açıklamaları i18n dosyalarında (flow.explain.*). Burada bilinen servis metotları için
 * "bu metot ne yapar" açıklamaları var; metot adları nokta içerdiği için i18n anahtarı olarak değil,
 * dil başına sözlük olarak tutulur.
 */
type Lang = 'tr' | 'en';

const METHODS: Record<string, Record<Lang, string>> = {
  'ActiveUserService.resolve': {
    tr: "Oturumdaki kullanıcı id'siyle kullanıcı veritabanından okunur: hesap silinmiş veya devre dışı bırakılmışsa oturum o an düşürülür. Rol her istekte veritabanından alınır, oturumdaki eski bilgiye güvenilmez.",
    en: 'The user is loaded from the database by the session user id: if the login was disabled the session is dropped right away. The role always comes from the database, not from stale session data.',
  },
  'AccessPolicy.assertAccountAccess': {
    tr: 'Sahiplik kontrolü: çalışan her hesaba erişir, müşteri sadece kendi hesabına. Başkasının hesabıysa 404 döner; böylece hesabın var olup olmadığı bile sızmaz (BOLA koruması).',
    en: "Ownership check: employees can access any account, customers only their own. Someone else's account returns 404, so not even its existence leaks (BOLA protection).",
  },
  'AccessPolicy.assertCustomerAccess': {
    tr: 'Sahiplik kontrolü: müşteri sadece kendi müşteri kaydına erişebilir, başkasınınki için 404 döner.',
    en: 'Ownership check: a customer can only access their own record; others return 404.',
  },
  'AccessPolicy.assertTransactionAccess': {
    tr: 'Müşteri sadece gönderen veya alan hesabı kendisine ait olan işlemleri görebilir.',
    en: 'A customer can only see transactions where they own the source or target account.',
  },
  'TransactionsService.deposit': {
    tr: 'Para yatırma: hedef hesap ve tutarla ortak işlem akışını (execute) başlatır.',
    en: 'Deposit: starts the shared transaction flow (execute) with the target account and amount.',
  },
  'TransactionsService.withdraw': {
    tr: 'Para çekme: kaynak hesap ve tutarla ortak işlem akışını (execute) başlatır.',
    en: 'Withdrawal: starts the shared transaction flow (execute) with the source account and amount.',
  },
  'TransactionsService.transfer': {
    tr: "Transfer: alıcı IBAN verildiyse önce hesap id'sine çevrilir, sonra ortak işlem akışı (execute) başlar.",
    en: 'Transfer: a recipient IBAN is resolved to an account id first, then the shared flow (execute) starts.',
  },
  'TransactionsService.execute': {
    tr: 'Tüm para hareketlerinin ortak akışı: 1) aynı Idempotency-Key ile daha önce işlem yapıldıysa onu döndür, 2) işlemi PENDING olarak kaydet, 3) tek bir veritabanı transaction’ında bakiyeleri güncelle, 4) iş kuralı ihlalinde işlemi FAILED olarak işaretle.',
    en: 'Shared flow of every money movement: 1) return the earlier result for a repeated Idempotency-Key, 2) record the transaction as PENDING, 3) update balances in a single database transaction, 4) mark it FAILED on a business rule violation.',
  },
  'IdempotencyService.find': {
    tr: "Idempotency kontrolü: bu kullanıcı aynı anahtarla daha önce istek attıysa para ikinci kez hareket ettirilmez, ilk sonuç döner.",
    en: 'Idempotency check: if this user already sent the same key, money is not moved twice; the first result is returned.',
  },
  'TransactionsService.resolveCurrency': {
    tr: 'İşlemin para birimi hesaplardan belirlenir (transferde iki hesabın para birimi aynı olmalı).',
    en: 'The currency is taken from the accounts (both accounts must share it for a transfer).',
  },
  'TransactionRecordService.createPending': {
    tr: 'İşlem benzersiz bir işlem numarasıyla PENDING durumunda kaydedilir. Sonradan başarısız olsa bile kaydı kalır.',
    en: 'The transaction is stored as PENDING with a unique reference number. It stays recorded even if it fails later.',
  },
  'MoneyMovementService.apply': {
    tr: 'Atomik kısım: hesaplar kilitlenir, kurallar (aktiflik, bakiye, para birimi) kontrol edilir, bakiyeler güncellenir, hareket (ledger) satırları eklenir ve işlem SUCCESS olur. Hepsi aynı transaction içinde: biri başarısız olursa hiçbiri kalıcı olmaz.',
    en: 'The atomic part: accounts are locked, rules (active, balance, currency) are checked, balances are updated, ledger rows are inserted and the transaction becomes SUCCESS. All in one transaction: if any step fails nothing is persisted.',
  },
  'MoneyMovementService.lockAccounts': {
    tr: "Hesap satırları tek sorguda SELECT … FOR NO KEY UPDATE ile kilitlenir (yabancı anahtar kontrollerini bloklamaz, deadlock'u önler). Kilitler hep id sırasıyla alınır; A→B ve B→A transferleri aynı anda gelse de deadlock oluşmaz.",
    en: 'Account rows are locked in one query with SELECT … FOR NO KEY UPDATE (does not block foreign key checks, avoiding deadlocks), always in id order, so simultaneous A→B and B→A transfers cannot deadlock.',
  },
  'TransactionRecordService.markFailed': {
    tr: 'İş kuralı ihlali: işlem FAILED olarak, hata koduyla birlikte kaydedilir; bakiyeler değişmez.',
    en: 'Business rule violation: the transaction is recorded as FAILED with an error code; balances do not change.',
  },
  'TransactionsService.resolveTargetAccountId': {
    tr: "Alıcı IBAN'ı hesap id'sine çevrilir.",
    en: 'The recipient IBAN is resolved to an account id.',
  },
  'BatchTransferService.execute': {
    tr: 'Toplu transfer: tüm hesaplar tek sorguda kilitlenir, toplam tutar bir kez kontrol edilir; işlemler, ledger satırları ve bakiyeler alıcı sayısından bağımsız olarak üç toplu sorguyla yazılır. Ya hep ya hiç.',
    en: 'Batch transfer: all accounts are locked in one query and the total is checked once; transactions, ledger rows and balances are written with three bulk queries regardless of recipient count. All or nothing.',
  },
  'CustomersService.findAll': {
    tr: 'Müşteri listesi: arama koşulu oluşturulur, sayfa verisi ve toplam kayıt sayısı aynı transaction içinde okunur.',
    en: 'Customer list: the search filter is built; the page and the total count are read in one transaction.',
  },
  'TransactionHistoryService.findByAccount': {
    tr: 'Hesap hareketleri: tarih, tür, yön ve tutar filtreleriyle sayfalı ve sıralı liste.',
    en: 'Account history: a paged, sorted list with date, type, direction and amount filters.',
  },
  'TransactionListService.find': {
    tr: 'Tüm işlemler: filtreler (tarih, tür, durum, para birimi, arama) SQL koşuluna çevrilir, sayfalı okunur.',
    en: 'All transactions: filters (date, type, status, currency, search) become SQL conditions; read page by page.',
  },
  'AccountsService.lookupByNumber': {
    tr: 'IBAN ile hesap aranır. Müşteriye alıcının adı maskelenerek döner.',
    en: 'Account lookup by IBAN. The owner name is masked for customers.',
  },
  'ReportsService.getSummary': {
    tr: 'Rapor özeti: giriş/çıkış toplamları tek bir REPEATABLE READ anlık görüntüsünde hesaplanır, rakamlar birbiriyle tutarlı olur.',
    en: 'Report summary: totals are computed in a single REPEATABLE READ snapshot so the numbers stay consistent.',
  },
  'AuthService.validateCredentials': {
    tr: 'Giriş: e-posta ile kullanıcı bulunur, şifre argon2id ile doğrulanır. Kullanıcı yoksa da aynı süre harcanır (zamanlama saldırısına karşı).',
    en: 'Login: the user is found by e-mail and the password verified with argon2id. Missing users take the same time (timing attack protection).',
  },
  'LoginThrottleService.assertNotLocked': {
    tr: '15 dakikada 5 hatalı denemeden sonra giriş geçici olarak kilitlenir (Redis sayacı).',
    en: 'After 5 failed attempts in 15 minutes login is temporarily locked (Redis counter).',
  },
};

export function explainMethod(name: string, locale: string): string | undefined {
  return METHODS[name]?.[locale === 'en' ? 'en' : 'tr'];
}
