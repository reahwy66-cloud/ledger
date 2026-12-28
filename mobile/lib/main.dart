// تطبيق رواء ستوديو: غلاف أصلي للداش بورد الكاملة (riwaa.me) مع إشعارات Firebase.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

const home = 'https://riwaa.me/dashboard-v2/';
const ink = Color(0xFF2F3A34);
const bg = Color(0xFFE8ECE6);
final local = FlutterLocalNotificationsPlugin();
const channel = AndroidNotificationChannel('riwaa', 'مواعيد وتنبيهات رواء',
    description: 'تذكير بالمواعيد والمواعيد الجديدة', importance: Importance.high);

@pragma('vm:entry-point')
Future<void> _bgHandler(RemoteMessage m) async {
  await Firebase.initializeApp();
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(
    statusBarColor: bg,
    statusBarIconBrightness: Brightness.dark,
    systemNavigationBarColor: bg,
    systemNavigationBarIconBrightness: Brightness.dark,
  ));
  try {
    await Firebase.initializeApp();
    FirebaseMessaging.onBackgroundMessage(_bgHandler);
  } catch (_) {}
  runApp(const RiwaaApp());
}

class RiwaaApp extends StatelessWidget {
  const RiwaaApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'رواء',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: ink), scaffoldBackgroundColor: bg),
        builder: (c, w) => Directionality(textDirection: TextDirection.rtl, child: w!),
        home: const Shell(),
      );
}

class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  late final WebViewController web;
  int progress = 0;
  bool offline = false;
  String? token;

  @override
  void initState() {
    super.initState();
    web = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(bg)
      ..addJavaScriptChannel('RiwaaApp', onMessageReceived: (m) {
        if (m.message == 'token') {
          _sendToken();
        } else if (m.message.startsWith('{')) {
          _handleFile(m.message);
        }
      })
      ..setNavigationDelegate(NavigationDelegate(
        onProgress: (p) => setState(() => progress = p),
        onPageStarted: (_) => setState(() => offline = false),
        onPageFinished: (_) => _sendToken(),
        onWebResourceError: (e) {
          if (e.isForMainFrame ?? false) setState(() => offline = true);
        },
        onNavigationRequest: (r) {
          final u = Uri.tryParse(r.url);
          if (u == null) return NavigationDecision.prevent;
          final inside = (u.scheme == 'https' || u.scheme == 'http') &&
              (u.host == 'riwaa.me' || u.host.endsWith('.riwaa.me') || u.host.endsWith('supabase.co'));
          if (inside || u.scheme == 'about' || u.scheme == 'data' || u.scheme == 'blob') {
            return NavigationDecision.navigate;
          }
          launchUrl(u, mode: LaunchMode.externalApplication);
          return NavigationDecision.prevent;
        },
      ));
    final p = web.platform;
    if (p is AndroidWebViewController) {
      p.setMediaPlaybackRequiresUserGesture(false);
      AndroidWebViewController.enableDebugging(false);
    }
    web.loadRequest(Uri.parse(home));
    _setupPush();
  }

  Future<void> _setupPush() async {
    try {
      await local.initialize(
        const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')),
        onDidReceiveNotificationResponse: (r) => _open(r.payload),
      );
      await local
          .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
          ?.createNotificationChannel(channel);
      final fm = FirebaseMessaging.instance;
      await fm.requestPermission();
      token = await fm.getToken();
      fm.onTokenRefresh.listen((t) {
        token = t;
        _sendToken();
      });
      _sendToken();
      FirebaseMessaging.onMessage.listen((m) {
        final n = m.notification;
        if (n == null) return;
        local.show(
          m.hashCode,
          n.title,
          n.body,
          NotificationDetails(
              android: AndroidNotificationDetails(channel.id, channel.name,
                  channelDescription: channel.description,
                  importance: Importance.high,
                  priority: Priority.high,
                  color: ink)),
          payload: m.data['url'],
        );
      });
      FirebaseMessaging.onMessageOpenedApp.listen((m) => _open(m.data['url']));
      final first = await fm.getInitialMessage();
      if (first != null) _open(first.data['url']);
    } catch (_) {}
  }

  // الداش بورد بتسجّل الجهاز باسم المستخدم المسجّل دخول
  void _sendToken() {
    final t = token;
    if (t == null) return;
    web.runJavaScript("window.__RIWAA_FCM__='$t';window.riwaaOnFcm&&window.riwaaOnFcm('$t');");
  }

  // الداش بورد بتبعت ملفات (متل PDF العقود): بنحفظها وبنفتح المشاركة (واتساب، الملفات…)
  Future<void> _handleFile(String raw) async {
    try {
      final j = jsonDecode(raw) as Map<String, dynamic>;
      if (j['type'] != 'file') return;
      final dir = await getTemporaryDirectory();
      final name = (j['name'] as String? ?? 'riwaa.pdf').replaceAll(RegExp(r'[\\/:*?"<>|]'), ' ');
      final f = File('${dir.path}/$name');
      await f.writeAsBytes(base64Decode(j['data'] as String));
      await Share.shareXFiles([XFile(f.path, mimeType: j['mime'] as String?)], subject: name);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('ما قدرت احفظ الملف: $e')));
    }
  }

  void _open(String? url) {
    if (url == null || url.isEmpty) return;
    final u = Uri.parse('https://riwaa.me').resolve(url);
    web.loadRequest(u);
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        if (await web.canGoBack()) {
          web.goBack();
        } else {
          SystemNavigator.pop();
        }
      },
      child: Scaffold(
        body: SafeArea(
          child: Stack(children: [
            WebViewWidget(controller: web),
            if (progress < 100 && !offline)
              Positioned(
                  top: 0,
                  left: 0,
                  right: 0,
                  child: LinearProgressIndicator(
                      value: progress / 100, minHeight: 2, color: ink, backgroundColor: Colors.transparent)),
            if (offline) _Offline(onRetry: () => web.reload()),
          ]),
        ),
      ),
    );
  }
}

class _Offline extends StatelessWidget {
  const _Offline({required this.onRetry});
  final VoidCallback onRetry;
  @override
  Widget build(BuildContext context) => Container(
        color: bg,
        alignment: Alignment.center,
        padding: const EdgeInsets.all(32),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const Text('رواء', style: TextStyle(fontSize: 34, fontWeight: FontWeight.w700, color: ink)),
          const SizedBox(height: 12),
          const Text('ما في اتصال بالإنترنت', style: TextStyle(fontSize: 16, color: ink)),
          const SizedBox(height: 24),
          FilledButton(
            style: FilledButton.styleFrom(
                backgroundColor: ink,
                padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 14),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
            onPressed: onRetry,
            child: const Text('جرّب مرة تانية'),
          ),
        ]),
      );
}
