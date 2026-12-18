// رواء ستوديو — تطبيق المواعيد مع إشعارات Firebase.
// يقرأ ويكتب على نفس قاعدة بيانات الداش بورد (Supabase rwa2).
import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

const supabaseUrl = 'https://gvnpixjkcmbrdfefbamr.supabase.co';
const supabaseAnonKey =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd2bnBpeGprY21icmRmZWZiYW1yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ5MDAyNDAsImV4cCI6MjEwMDQ3NjI0MH0.PPuHBLPRwFPvjMgoIWHCubDTX9at5gSgn4QKxcgsbQI';

const green = Color(0xFF205F4C);
const ink = Color(0xFF19352D);
const bg = Color(0xFFF3F5EE);

const apptTypes = <String, (String, String)>{
  'meeting': ('لقاء زبون', '🤝'),
  'shoot': ('تصوير', '🎬'),
  'delivery': ('تسليم فيديوهات', '📦'),
  'publish': ('نشر', '📣'),
};

@pragma('vm:entry-point')
Future<void> _bgHandler(RemoteMessage message) async {
  await Firebase.initializeApp();
}

final navKey = GlobalKey<NavigatorState>();
final messengerKey = GlobalKey<ScaffoldMessengerState>();

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp();
  FirebaseMessaging.onBackgroundMessage(_bgHandler);
  await Supabase.initialize(url: supabaseUrl, anonKey: supabaseAnonKey);
  runApp(const RiwaaApp());
}

SupabaseClient get sb => Supabase.instance.client;

class RiwaaApp extends StatelessWidget {
  const RiwaaApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'رواء',
      navigatorKey: navKey,
      scaffoldMessengerKey: messengerKey,
      debugShowCheckedModeBanner: false,
      locale: const Locale('ar'),
      supportedLocales: const [Locale('ar'), Locale('en')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: green, primary: green),
        scaffoldBackgroundColor: bg,
        appBarTheme: const AppBarTheme(backgroundColor: bg, foregroundColor: ink, centerTitle: false),
        cardTheme: CardThemeData(
          color: Colors.white,
          elevation: 0,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: const BorderSide(color: Color(0xFFDEE5D9))),
        ),
      ),
      home: StreamBuilder<AuthState>(
        stream: sb.auth.onAuthStateChange,
        builder: (context, _) => sb.auth.currentSession == null ? const LoginPage() : const HomePage(),
      ),
    );
  }
}

void toast(String msg, {bool error = false}) {
  messengerKey.currentState?.showSnackBar(SnackBar(content: Text(msg), backgroundColor: error ? const Color(0xFF9A443B) : ink));
}

/* ───────── Login ───────── */
class LoginPage extends StatefulWidget {
  const LoginPage({super.key});
  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final email = TextEditingController(), pass = TextEditingController();
  bool busy = false;
  String? error;

  Future<void> login() async {
    setState(() { busy = true; error = null; });
    try {
      await sb.auth.signInWithPassword(email: email.text.trim(), password: pass.text);
    } on AuthException catch (e) {
      setState(() => error = 'الإيميل أو كلمة السر غلط (${e.message})');
    } catch (e) {
      setState(() => error = 'ما قدرت اتصل: $e');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  const Text('رواء ستوديو', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: ink)),
                  const SizedBox(height: 4),
                  const Text('المواعيد والإشعارات', style: TextStyle(color: Colors.black54)),
                  const SizedBox(height: 24),
                  TextField(controller: email, keyboardType: TextInputType.emailAddress, textDirection: TextDirection.ltr, decoration: const InputDecoration(labelText: 'الإيميل', border: OutlineInputBorder())),
                  const SizedBox(height: 12),
                  TextField(controller: pass, obscureText: true, textDirection: TextDirection.ltr, decoration: const InputDecoration(labelText: 'كلمة السر', border: OutlineInputBorder())),
                  if (error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(error!, style: const TextStyle(color: Color(0xFFB44A43)))),
                  const SizedBox(height: 20),
                  FilledButton(onPressed: busy ? null : login, child: Padding(padding: const EdgeInsets.all(12), child: Text(busy ? 'جاري الدخول…' : 'دخول'))),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/* ───────── Data ───────── */
class Appt {
  final String id;
  final int version;
  final Map<String, dynamic> data;
  Appt(this.id, this.version, this.data);
  String get date => (data['date'] ?? '') as String;
  String get time => (data['time'] ?? '12:00') as String;
  String get type => (data['type'] ?? 'meeting') as String;
  String get status => (data['status'] ?? 'active') as String;
}

class Store {
  String role = '';
  String name = '';
  String userId = '';
  String? ownerUserId;
  List<Appt> appts = [];
  Map<String, String> customers = {};

  Future<void> load() async {
    final res = await sb.rpc('rwa2_snapshot');
    final d = (res is String ? jsonDecode(res) : res) as Map<String, dynamic>;
    role = '${d['role'] ?? ''}';
    name = '${d['name'] ?? ''}';
    userId = '${d['user_id'] ?? sb.auth.currentUser?.id ?? ''}';
    final recs = ((d['records'] ?? []) as List).cast<Map<String, dynamic>>();
    customers = {
      for (final r in recs.where((r) => r['kind'] == 'customer' && (r['data']?['status'] ?? '') != 'cancelled'))
        '${r['id']}': '${r['data']?['name'] ?? ''}'
    };
    final today = DateTime.now().toIso8601String().substring(0, 10);
    appts = recs
        .where((r) => r['kind'] == 'appointment')
        .map((r) => Appt('${r['id']}', (r['version'] ?? 0) as int, Map<String, dynamic>.from(r['data'] ?? {})))
        .where((a) => a.status != 'cancelled' && (a.data['v'] == 2 || a.date.compareTo(today) >= 0))
        .toList()
      ..sort((a, b) => (a.date + a.time).compareTo(b.date + b.time));
    final members = ((d['members'] ?? []) as List).cast<Map<String, dynamic>>();
    ownerUserId = members.cast<Map<String, dynamic>?>().firstWhere((m) => m?['role'] == 'owner', orElse: () => null)?['user_id'] as String?;
    ownerUserId ??= recs.cast<Map<String, dynamic>?>().firstWhere((r) => r?['kind'] == 'config' && r?['data']?['key'] == 'notify', orElse: () => null)?['data']?['owner_user_id'] as String?;
    if (role == 'owner') ownerUserId ??= userId;
  }

  String uuid() {
    final r = Random.secure();
    final b = List<int>.generate(16, (_) => r.nextInt(256));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    final h = b.map((x) => x.toRadixString(16).padLeft(2, '0')).join();
    return '${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}';
  }

  Future<void> save(String? id, int? version, Map<String, dynamic> data) async {
    final isNew = id == null;
    final recId = id ?? uuid();
    data['v'] = 2;
    if (isNew) {
      data['created_by'] = name;
      data['created_role'] = role;
      data['created_at'] = DateTime.now().toUtc().toIso8601String();
    }
    await sb.rpc('rwa2_save_record', params: {
      'p': {'id': recId, 'kind': 'appointment', if (version != null) 'version': version, 'data': data}
    });
    await scheduleReminders(recId, data, isNew);
  }

  /// Same reminder rows the web dashboard writes; the server sends them as push + FCM.
  Future<void> scheduleReminders(String id, Map<String, dynamic> d, bool isNew) async {
    try {
      final at = DateTime.parse('${d['date']}T${d['time'] ?? '12:00'}:00+03:00');
      final now = DateTime.now();
      final t = apptTypes[d['type']] ?? ('موعد', '📅');
      final who = customers[d['customer_id']];
      final title = '${t.$2} ${t.$1}${who != null ? ' · $who' : ''}';
      Map<String, dynamic> row(String key, DateTime due, String body) => {
            'id': 'scheduled_v2appt_${id}_$key',
            'data': {
              'type': 'scheduled_push', 'status': 'pending', 'title': title, 'body': body,
              'dueAt': due.toUtc().toIso8601String(), 'url': '/dashboard-v2/?view=appointments',
              'tag': 'v2appt-$id-$key', 'userId': ownerUserId, 'v2AppointmentId': id,
              'createdAt': now.toUtc().toIso8601String(),
            },
            'updated_at': now.toUtc().toIso8601String(),
          };
      for (final k in ['1h', 'now']) {
        await sb.from('notifications').update({
          'data': {'type': 'scheduled_push', 'status': 'cancelled', 'v2AppointmentId': id},
          'updated_at': now.toUtc().toIso8601String(),
        }).eq('id', 'scheduled_v2appt_${id}_$k');
      }
      final rows = <Map<String, dynamic>>[];
      if (isNew && role != 'owner') rows.add(row('new', now.add(const Duration(seconds: 5)), 'موعد جديد من $name: ${d['date']} الساعة ${d['time']}'));
      if (d['status'] == 'active' && at.subtract(const Duration(hours: 1)).isAfter(now)) rows.add(row('1h', at.subtract(const Duration(hours: 1)), 'بعد ساعة: ${d['name'] ?? t.$1} الساعة ${d['time']}'));
      if (d['status'] == 'active' && at.isAfter(now)) rows.add(row('now', at, 'هلّق: ${d['name'] ?? t.$1}'));
      if (rows.isNotEmpty) await sb.from('notifications').upsert(rows);
    } catch (e) {
      toast('انحفظ الموعد بس الإشعار ما انسجّل: $e', error: true);
    }
  }

  /// Registers this phone's Firebase token so the server can reach it.
  Future<void> registerDevice() async {
    final fm = FirebaseMessaging.instance;
    final perm = await fm.requestPermission();
    if (perm.authorizationStatus == AuthorizationStatus.denied) {
      toast('الإشعارات مسكّرة. فتّحها من إعدادات الموبايل', error: true);
      return;
    }
    final token = await fm.getToken();
    if (token == null) return;
    final uid = sb.auth.currentUser?.id;
    final key = base64Url.encode(utf8.encode(token)).replaceAll('=', '');
    await sb.from('notifications').upsert({
      'id': 'fcm_${key.substring(key.length - 40)}',
      'data': {'type': 'fcm_token', 'userId': uid, 'token': token, 'platform': 'android', 'name': name, 'role': role, 'active': true, 'updatedAt': DateTime.now().toUtc().toIso8601String()},
      'updated_at': DateTime.now().toUtc().toIso8601String(),
    });
  }
}

/* ───────── Home: appointments ───────── */
class HomePage extends StatefulWidget {
  const HomePage({super.key});
  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  final store = Store();
  bool loading = true;
  String filter = 'all';
  StreamSubscription<RemoteMessage>? sub;

  @override
  void initState() {
    super.initState();
    refresh(first: true);
    sub = FirebaseMessaging.onMessage.listen((m) {
      toast('${m.notification?.title ?? 'موعد'} — ${m.notification?.body ?? ''}');
      refresh();
    });
    FirebaseMessaging.onMessageOpenedApp.listen((_) => refresh());
  }

  @override
  void dispose() {
    sub?.cancel();
    super.dispose();
  }

  Future<void> refresh({bool first = false}) async {
    try {
      await store.load();
      if (first) store.registerDevice().catchError((Object e) => toast('ما قدرت فعّل الإشعارات: $e', error: true));
    } catch (e) {
      toast('ما قدرت حمّل المواعيد: $e', error: true);
    }
    if (mounted) setState(() => loading = false);
  }

  String dayLabel(String d) {
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final tomorrow = DateTime.now().add(const Duration(days: 1)).toIso8601String().substring(0, 10);
    if (d == today) return 'اليوم';
    if (d == tomorrow) return 'بكرا';
    const days = ['الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'];
    final dt = DateTime.tryParse(d);
    return dt == null ? d : '${days[dt.weekday - 1]} ${dt.day}/${dt.month}';
  }

  @override
  Widget build(BuildContext context) {
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final list = store.appts.where((a) => filter == 'all' || a.type == filter).toList();
    final upcoming = list.where((a) => a.date.compareTo(today) >= 0 && a.status != 'closed').toList();
    final days = upcoming.map((a) => a.date).toSet().toList()..sort();
    final canWrite = ['owner', 'finance', 'sales'].contains(store.role);
    return Scaffold(
      appBar: AppBar(
        title: const Text('المواعيد', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(onPressed: refresh, icon: const Icon(Icons.refresh)),
          PopupMenuButton<String>(
            onSelected: (v) async {
              if (v == 'push') {
                await store.registerDevice();
                toast('تفعّلت الإشعارات على هالموبايل ✓');
              }
              if (v == 'logout') await sb.auth.signOut();
            },
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'push', child: Text('🔔 فعّل الإشعارات')),
              PopupMenuItem(value: 'logout', child: Text('تسجيل الخروج')),
            ],
          ),
        ],
      ),
      floatingActionButton: canWrite
          ? FloatingActionButton.extended(onPressed: () => openForm(null), icon: const Icon(Icons.add), label: const Text('موعد'), backgroundColor: green, foregroundColor: Colors.white)
          : null,
      body: loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: refresh,
              child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 100), children: [
                if (store.name.isNotEmpty) Text('أهلاً، ${store.name}', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: ink)),
                const SizedBox(height: 12),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(children: [
                    chip('all', 'الكل'),
                    for (final e in apptTypes.entries) chip(e.key, '${e.value.$2} ${e.value.$1}'),
                  ]),
                ),
                const SizedBox(height: 12),
                if (days.isEmpty) const Padding(padding: EdgeInsets.all(40), child: Center(child: Text('ما في مواعيد جاية', style: TextStyle(color: Colors.black54)))),
                for (final d in days)
                  Card(
                    margin: const EdgeInsets.only(bottom: 12),
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(dayLabel(d), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: ink)),
                        const SizedBox(height: 6),
                        for (final a in upcoming.where((a) => a.date == d)) tile(a, canWrite),
                      ]),
                    ),
                  ),
              ]),
            ),
    );
  }

  Widget chip(String key, String label) => Padding(
        padding: const EdgeInsetsDirectional.only(end: 8),
        child: ChoiceChip(label: Text(label), selected: filter == key, onSelected: (_) => setState(() => filter = key), selectedColor: const Color(0xFFCDDDBA)),
      );

  Widget tile(Appt a, bool canWrite) {
    final t = apptTypes[a.type] ?? ('موعد', '📅');
    final who = store.customers[a.data['customer_id']];
    return InkWell(
      onTap: canWrite ? () => openForm(a) : null,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            width: 62,
            padding: const EdgeInsets.symmetric(vertical: 8),
            decoration: BoxDecoration(color: const Color(0xFFEAF0DF), borderRadius: BorderRadius.circular(12)),
            child: Column(children: [
              Text(a.time, textDirection: TextDirection.ltr, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
              Text('${a.data['minutes'] ?? 60} د', style: const TextStyle(fontSize: 11, color: Colors.black54)),
            ]),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${t.$2} ${a.data['name'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
              Text('${t.$1}${who != null ? ' · $who' : ''} · مع ${a.data['assignee'] ?? 'محمد'}', style: const TextStyle(fontSize: 12, color: Colors.black54)),
              if ((a.data['note'] ?? '').toString().isNotEmpty) Text('${a.data['note']}', style: const TextStyle(fontSize: 12)),
              Text('عملها: ${a.data['created_by'] ?? 'محمد'}', style: const TextStyle(fontSize: 11, color: Colors.black45)),
            ]),
          ),
          if (canWrite)
            IconButton(
              tooltip: 'تم',
              icon: const Icon(Icons.check_circle_outline, color: green),
              onPressed: () async {
                final data = Map<String, dynamic>.from(a.data)..['status'] = 'closed';
                try {
                  await store.save(a.id, a.version, data);
                  toast('تمام ✓');
                  refresh();
                } catch (e) {
                  toast('ما انحفظ: $e', error: true);
                }
              },
            ),
        ]),
      ),
    );
  }

  Future<void> openForm(Appt? a) async {
    final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => ApptForm(store: store, appt: a)));
    if (saved == true) refresh();
  }
}

/* ───────── Add / edit appointment ───────── */
class ApptForm extends StatefulWidget {
  final Store store;
  final Appt? appt;
  const ApptForm({super.key, required this.store, this.appt});
  @override
  State<ApptForm> createState() => _ApptFormState();
}

class _ApptFormState extends State<ApptForm> {
  late Map<String, dynamic> d;
  late TextEditingController title, assignee, note, minutes;
  bool busy = false;

  @override
  void initState() {
    super.initState();
    d = Map<String, dynamic>.from(widget.appt?.data ?? {
      'type': 'meeting',
      'date': DateTime.now().toIso8601String().substring(0, 10),
      'time': '12:00',
      'status': 'active',
    });
    title = TextEditingController(text: d['name'] ?? '');
    assignee = TextEditingController(text: d['assignee'] ?? 'محمد');
    note = TextEditingController(text: d['note'] ?? '');
    minutes = TextEditingController(text: '${d['minutes'] ?? 60}');
  }

  Future<void> save() async {
    if (title.text.trim().isEmpty) {
      toast('اكتب عنوان للموعد', error: true);
      return;
    }
    setState(() => busy = true);
    d['name'] = title.text.trim();
    d['assignee'] = assignee.text.trim();
    d['note'] = note.text.trim();
    d['minutes'] = int.tryParse(minutes.text) ?? 60;
    try {
      await widget.store.save(widget.appt?.id, widget.appt?.version, d);
      if (mounted) Navigator.of(context).pop(true);
      toast('انحفظ الموعد ✓');
    } catch (e) {
      toast('ما انحفظ: $e', error: true);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final date = DateTime.tryParse(d['date'] ?? '') ?? DateTime.now();
    final tp = (d['time'] ?? '12:00').toString().split(':');
    return Scaffold(
      appBar: AppBar(title: Text(widget.appt == null ? 'موعد جديد' : 'تعديل الموعد')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        DropdownButtonFormField<String>(
          value: d['type'] ?? 'meeting',
          decoration: const InputDecoration(labelText: 'نوع الموعد', border: OutlineInputBorder()),
          items: [for (final e in apptTypes.entries) DropdownMenuItem(value: e.key, child: Text('${e.value.$2} ${e.value.$1}'))],
          onChanged: (v) => setState(() => d['type'] = v),
        ),
        const SizedBox(height: 12),
        TextField(controller: title, decoration: const InputDecoration(labelText: 'العنوان', border: OutlineInputBorder())),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
          value: widget.store.customers.containsKey(d['customer_id']) ? d['customer_id'] : '',
          decoration: const InputDecoration(labelText: 'الزبون', border: OutlineInputBorder()),
          items: [
            const DropdownMenuItem(value: '', child: Text('بدون زبون')),
            for (final e in widget.store.customers.entries) DropdownMenuItem(value: e.key, child: Text(e.value)),
          ],
          onChanged: (v) => setState(() => d['customer_id'] = v ?? ''),
        ),
        const SizedBox(height: 12),
        Row(children: [
          Expanded(
            child: OutlinedButton.icon(
              icon: const Icon(Icons.calendar_today),
              label: Text('${d['date']}', textDirection: TextDirection.ltr),
              onPressed: () async {
                final p = await showDatePicker(context: context, initialDate: date, firstDate: DateTime(2026), lastDate: DateTime(2030));
                if (p != null) setState(() => d['date'] = p.toIso8601String().substring(0, 10));
              },
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: OutlinedButton.icon(
              icon: const Icon(Icons.access_time),
              label: Text('${d['time']}', textDirection: TextDirection.ltr),
              onPressed: () async {
                final p = await showTimePicker(context: context, initialTime: TimeOfDay(hour: int.tryParse(tp[0]) ?? 12, minute: int.tryParse(tp.length > 1 ? tp[1] : '0') ?? 0));
                if (p != null) setState(() => d['time'] = '${p.hour.toString().padLeft(2, '0')}:${p.minute.toString().padLeft(2, '0')}');
              },
            ),
          ),
        ]),
        const SizedBox(height: 12),
        Row(children: [
          Expanded(child: TextField(controller: minutes, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'المدة بالدقائق', border: OutlineInputBorder()))),
          const SizedBox(width: 10),
          Expanded(child: TextField(controller: assignee, decoration: const InputDecoration(labelText: 'مع مين', border: OutlineInputBorder()))),
        ]),
        const SizedBox(height: 12),
        TextField(controller: note, maxLines: 3, decoration: const InputDecoration(labelText: 'ملاحظات', border: OutlineInputBorder())),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
          value: d['status'] ?? 'active',
          decoration: const InputDecoration(labelText: 'الحالة', border: OutlineInputBorder()),
          items: const [
            DropdownMenuItem(value: 'active', child: Text('محدد')),
            DropdownMenuItem(value: 'closed', child: Text('تم')),
            DropdownMenuItem(value: 'cancelled', child: Text('ملغى')),
          ],
          onChanged: (v) => setState(() => d['status'] = v),
        ),
        const SizedBox(height: 20),
        FilledButton(onPressed: busy ? null : save, child: Padding(padding: const EdgeInsets.all(12), child: Text(busy ? 'جاري الحفظ…' : 'حفظ'))),
      ]),
    );
  }
}
