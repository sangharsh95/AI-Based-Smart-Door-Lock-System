import React, { useEffect, useState, useRef, useMemo } from 'react';
import axios from 'axios';
import { API_URL } from '../config';
import { io } from 'socket.io-client';
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import {
  ShieldAlert, ShieldCheck, Users, Activity, Lock, Unlock,
  Search, Download, Trash2, CheckCircle2, Clock, UserCheck,
  AlertTriangle, RefreshCw, LogOut, Radio, KeyRound, Eye,
  SlidersHorizontal, X
} from 'lucide-react';
import AdminLogin from './AdminLogin';

export default function AdminDashboard() {
  const [token, setToken] = useState(localStorage.getItem('adminToken'));
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [modalUser, setModalUser] = useState(null);
  const [inspectUser, setInspectUser] = useState(null);
  const [panicMode, setPanicMode] = useState(false);
  const [threatAlert, setThreatAlert] = useState(null); // { type, message, time, snapshot }
  const [previewSnapshot, setPreviewSnapshot] = useState(null); // { src, title, time }
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all | pending | approved
  const [doorStatus, setDoorStatus] = useState('LOCKED');
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [systemUptime, setSystemUptime] = useState('00:00:00');

  const audioRef = useRef(new Audio('https://actions.google.com/sounds/v1/alarms/alarm_clock.ogg'));
  const startTimeRef = useRef(Date.now());

  // Uptime timer
  useEffect(() => {
    const timer = setInterval(() => {
      const diff = Math.floor((Date.now() - startTimeRef.current) / 1000);
      const h = String(Math.floor(diff / 3600)).padStart(2, '0');
      const m = String(Math.floor((diff % 3600) / 60)).padStart(2, '0');
      const s = String(diff % 60).padStart(2, '0');
      setSystemUptime(`${h}:${m}:${s}`);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchData = async () => {
    try {
      const uRes = await axios.get(`${API_URL}/api/users/list`, {
        headers: { Authorization: 'Bearer ' + token }
      });
      setUsers(uRes.data);
      const lRes = await axios.get(`${API_URL}/api/logs`, {
        headers: { Authorization: 'Bearer ' + token }
      });
      setLogs(lRes.data);
    } catch (e) {
      if (e.response && e.response.status === 401) {
        localStorage.removeItem('adminToken');
        setToken(null);
      }
    }
  };

  useEffect(() => {
    if (!token) return;
    fetchData();

    const socket = io(`${API_URL}`);

    socket.on('new_user', (user) => {
      setUsers((prev) => [user, ...prev]);
    });

    socket.on('user_updated', (user) => {
      setUsers((prev) => prev.map((u) => (u._id === user._id ? user : u)));
    });

    socket.on('user_deleted', (id) => {
      setUsers((prev) => prev.filter((u) => u._id !== id));
    });

    socket.on('new_log', (log) => {
      setLogs((prev) => [log, ...prev].slice(0, 100));
    });

    socket.on('log_deleted', (id) => {
      setLogs((prev) => prev.filter((l) => l._id !== id));
    });

    socket.on('logs_cleared', () => {
      setLogs([]);
    });

    socket.on('door_status', (data) => {
      setDoorStatus(data.status);
      if (data.status === 'UNLOCKED') {
        setTimeout(() => setDoorStatus('LOCKED'), (data.duration || 5) * 1000);
      }
    });

    socket.on('panic_alarm', (log) => {
      const status = log?.access_status || '';
      const time = new Date().toLocaleTimeString();
      const snapshot = typeof log?.snapshot === 'string' && log.snapshot.startsWith('data:image/') ? log.snapshot : null;

      if (status.includes('Multiple Faces')) {
        setThreatAlert({
          type: 'MULTIPLE_FACES',
          message: `Multiple faces detected at the door — access denied. (${time})`,
          label: '⚠️ INTRUSION ATTEMPT',
          color: 'orange',
          snapshot
        });
      } else if (status.includes('Aggressive') || status.includes('Aggress')) {
        setThreatAlert({
          type: 'AGGRESSIVE',
          message: `Aggressive behavior detected at the door — access denied. (${time})`,
          label: '⚠️ AGGRESSION DETECTED',
          color: 'orange',
          snapshot
        });
      } else {
        // Coercion / silent panic — existing behavior
        setPanicMode(true);
        audioRef.current.loop = true;
        audioRef.current.play().catch(() => console.log('Audio autoplay blocked'));
        setThreatAlert({
          type: 'COERCION',
          message: `Duress / coercion detected — silent panic alarm active. Admin notified. (${time})`,
          label: '🚨 SILENT PANIC ALARM',
          color: 'red',
          snapshot
        });
      }
    });

    return () => socket.disconnect();
  }, [token]);

  const handleApprove = async () => {
    if (!modalUser) return;
    try {
      await axios.put(
        `${API_URL}/api/users/${modalUser._id}/approve`,
        {
          name: modalUser.newName,
          expires_in_minutes: modalUser.expiry,
          allowed_start_time: modalUser.startTime,
          allowed_end_time: modalUser.endTime
        },
        { headers: { Authorization: 'Bearer ' + token } }
      );
      setModalUser(null);
    } catch (e) {
      if (e.response && e.response.status === 401) {
        localStorage.removeItem('adminToken');
        setToken(null);
      } else {
        alert(e.message);
      }
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm('Delete this user biometric profile permanently?')) {
      await axios.delete(`${API_URL}/api/users/${id}`, {
        headers: { Authorization: 'Bearer ' + token }
      });
    }
  };

  const triggerRemoteUnlock = async (action = 'unlock') => {
    setRemoteLoading(true);
    try {
      await axios.post(
        `${API_URL}/api/admin/remote-unlock`,
        { action, duration: 5 },
        { headers: { Authorization: 'Bearer ' + token } }
      );
    } catch (err) {
      alert('Failed remote trigger: ' + err.message);
    } finally {
      setRemoteLoading(false);
    }
  };

  const dismissPanic = () => {
    setPanicMode(false);
    setThreatAlert(null);
    audioRef.current.pause();
    audioRef.current.currentTime = 0;
  };

  const handleDeleteLog = async (id, e) => {
    e.stopPropagation();
    try {
      await axios.delete(`${API_URL}/api/logs/${id}`, {
        headers: { Authorization: 'Bearer ' + token }
      });
      setLogs((prev) => prev.filter((l) => l._id !== id));
    } catch (err) {
      alert('Failed to delete log: ' + err.message);
    }
  };

  const handleClearAllLogs = async () => {
    if (!logs.length) return;
    if (window.confirm('Are you sure you want to delete ALL access event history? This action cannot be undone.')) {
      try {
        await axios.delete(`${API_URL}/api/logs/clear/all`, {
          headers: { Authorization: 'Bearer ' + token }
        });
        setLogs([]);
      } catch (err) {
        alert('Failed to clear logs: ' + err.message);
      }
    }
  };

  const exportLogsCSV = () => {
    if (!logs.length) return alert('No access logs to export.');
    const headers = ['Timestamp', 'User', 'Access Status', 'Log ID'];
    const rows = logs.map((l) => [
      `"${new Date(l.createdAt).toLocaleString()}"`,
      `"${l.user_name || 'Unknown'}"`,
      `"${l.access_status || 'N/A'}"`,
      `"${l._id}"`
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `smartlock_logs_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Filtered users
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const matchesSearch =
        (u.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (u.mobile || '').includes(searchQuery) ||
        (u.email || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (u.purpose || '').toLowerCase().includes(searchQuery.toLowerCase());

      if (statusFilter === 'pending') return matchesSearch && !u.admin_approved;
      if (statusFilter === 'approved') return matchesSearch && u.admin_approved;
      return matchesSearch;
    });
  }, [users, searchQuery, statusFilter]);

  // Analytics Metrics
  const grantedCount = logs.filter((l) => l.access_status?.includes('Granted')).length;
  const deniedCount = logs.filter((l) => l.access_status?.includes('Denied') || l.access_status?.includes('PANIC') || l.access_status?.includes('THREAT')).length;
  const pieData = [
    { name: 'Granted', value: grantedCount || 1, color: '#10b981' },
    { name: 'Denied / Panic', value: deniedCount || (grantedCount ? 0 : 1), color: '#ef4444' }
  ];

  const areaDataMap = {};
  logs.forEach((l) => {
    const hour = new Date(l.createdAt).getHours() + ':00';
    areaDataMap[hour] = (areaDataMap[hour] || 0) + 1;
  });
  const areaData = Object.keys(areaDataMap).map((k) => ({ time: k, accesses: areaDataMap[k] })).reverse();

  if (!token) return <AdminLogin onLogin={setToken} />;

  return (
    <div className={`min-h-screen text-slate-100 transition-colors duration-700 font-sans ${panicMode ? 'bg-gradient-to-br from-red-950 via-slate-900 to-black' : 'bg-gradient-to-br from-[#0a0f1d] via-[#0f172a] to-[#050814]'}`}>
      
      {/* Threat Alert Banner — specific message per threat type */}
      {threatAlert && (
        <div className={`fixed top-0 left-0 right-0 backdrop-blur-md text-white py-3 px-6 z-50 flex items-center justify-between shadow-2xl border-b animate-pulse ${threatAlert.color === 'red' ? 'bg-red-700/95 border-red-400' : 'bg-orange-600/95 border-orange-400'}`}>
          <div className="flex items-center space-x-4">
            <ShieldAlert className="w-8 h-8 text-white animate-bounce flex-none" />
            {threatAlert.snapshot && (
              <img
                src={threatAlert.snapshot}
                alt="Threat Snapshot"
                onClick={() => setPreviewSnapshot({ src: threatAlert.snapshot, title: threatAlert.label, time: threatAlert.message })}
                className="w-14 h-12 rounded-lg object-cover border-2 border-white/60 shadow-lg cursor-pointer hover:scale-105 transition-transform flex-none"
                title="Click to enlarge threat snapshot"
              />
            )}
            <div>
              <p className="font-extrabold tracking-wider text-lg uppercase">{threatAlert.label}</p>
              <p className="text-sm text-white/90 font-mono mt-0.5">{threatAlert.message}</p>
              {threatAlert.type === 'COERCION' && (
                <p className="text-xs text-red-200 mt-0.5">Silent unlock granted — person may be under duress. Verify on-site immediately.</p>
              )}
              {(threatAlert.type === 'MULTIPLE_FACES' || threatAlert.type === 'AGGRESSIVE') && (
                <p className="text-xs text-orange-200 mt-0.5">Door remains LOCKED. Check camera feed now.</p>
              )}
            </div>
          </div>
          <button onClick={dismissPanic} className="bg-black/30 hover:bg-black/50 px-5 py-2 rounded-lg text-sm font-semibold border border-white/20 transition-all flex-none">
            Acknowledge
          </button>
        </div>
      )}

      {/* Fallback banner if panicMode set without threatAlert */}
      {panicMode && !threatAlert && (
        <div className="fixed top-0 left-0 right-0 bg-red-600/95 backdrop-blur-md text-white py-3 px-6 z-50 flex items-center justify-between shadow-2xl border-b border-red-400 animate-pulse">
          <div className="flex items-center space-x-3">
            <ShieldAlert className="w-7 h-7 text-white animate-bounce" />
            <div>
              <p className="font-extrabold tracking-wider text-lg uppercase">Emergency Alert: Duress / Coercion Detected</p>
              <p className="text-xs text-red-100 font-mono">Silent Panic protocol activated by Emotion AI. System is logging telemetry.</p>
            </div>
          </div>
          <button onClick={dismissPanic} className="bg-black/30 hover:bg-black/50 px-5 py-2 rounded-lg text-sm font-semibold border border-white/20 transition-all">
            Acknowledge &amp; Mute Alarm
          </button>
        </div>
      )}

      {/* Navigation Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-slate-950/70 border-b border-slate-800/80 px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-500 via-blue-600 to-indigo-600 p-[2px] shadow-lg shadow-cyan-500/20">
              <div className="w-full h-full bg-slate-950 rounded-[10px] flex items-center justify-center">
                <Lock className="w-5 h-5 text-cyan-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h1 className="font-bold text-xl tracking-tight text-white">SmartLock Enterprise</h1>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 font-semibold">
                  v2.6 EDGE-AI
                </span>
              </div>
              <p className="text-xs text-slate-400 flex items-center gap-2">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                Live Node.js Telemetry Active • Uptime: <span className="font-mono text-cyan-300">{systemUptime}</span>
              </p>
            </div>
          </div>

          {/* Quick Action Bar */}
          <div className="flex items-center space-x-3 w-full md:w-auto justify-end">
            {/* IoT Door Status Indicator */}
            <div className={`px-4 py-2 rounded-xl flex items-center space-x-2 border transition-all ${
              doorStatus === 'UNLOCKED' 
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-400 shadow-lg shadow-emerald-500/10' 
                : doorStatus === 'LOCKDOWN'
                ? 'bg-red-500/20 border-red-500 text-red-400'
                : 'bg-slate-900 border-slate-800 text-slate-300'
            }`}>
              {doorStatus === 'UNLOCKED' ? <Unlock className="w-4 h-4 animate-pulse" /> : <Lock className="w-4 h-4 text-slate-400" />}
              <span className="text-xs font-mono font-bold tracking-wider">DOOR: {doorStatus}</span>
            </div>

            {/* Remote Unlock Trigger */}
            <button
              onClick={() => triggerRemoteUnlock('unlock')}
              disabled={remoteLoading}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-medium text-xs flex items-center space-x-2 shadow-lg shadow-blue-600/25 transition-all active:scale-95 disabled:opacity-50"
            >
              <Radio className={`w-3.5 h-3.5 ${remoteLoading ? 'animate-spin' : ''}`} />
              <span>Remote Unlock</span>
            </button>

            {/* Emergency Lockdown */}
            <button
              onClick={() => triggerRemoteUnlock('lockdown')}
              className="px-3 py-2 rounded-xl bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/40 text-xs font-semibold transition-all active:scale-95"
              title="Immediate Relay Lockdown"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => { localStorage.removeItem('adminToken'); setToken(null); }}
              className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700 hover:text-white transition-all"
              title="Logout session"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-6 py-8 space-y-8">
        
        {/* KPI Metrics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-800/80 hover:border-cyan-500/40 transition-all shadow-xl group">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Registered Enrollees</span>
              <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 group-hover:scale-110 transition-transform">
                <Users className="w-5 h-5" />
              </div>
            </div>
            <p className="text-3xl font-bold mt-2 text-white font-mono">{users.length}</p>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
              <UserCheck className="w-3 h-3 text-cyan-400" />
              {users.filter(u => u.admin_approved).length} active profiles
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-800/80 hover:border-amber-500/40 transition-all shadow-xl group">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Pending Approvals</span>
              <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 group-hover:scale-110 transition-transform">
                <Clock className="w-5 h-5" />
              </div>
            </div>
            <p className="text-3xl font-bold mt-2 text-amber-400 font-mono">
              {users.filter(u => !u.admin_approved).length}
            </p>
            <p className="text-xs text-slate-500 mt-1">Requires biometric review</p>
          </div>

          <div className="p-5 rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-800/80 hover:border-emerald-500/40 transition-all shadow-xl group">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Access Events</span>
              <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 group-hover:scale-110 transition-transform">
                <Activity className="w-5 h-5" />
              </div>
            </div>
            <p className="text-3xl font-bold mt-2 text-white font-mono">{logs.length}</p>
            <p className="text-xs text-emerald-400 mt-1 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              {grantedCount} successfully verified
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-800/80 hover:border-red-500/40 transition-all shadow-xl group">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Security Denials</span>
              <div className="p-2.5 rounded-xl bg-red-500/10 text-red-400 border border-red-500/20 group-hover:scale-110 transition-transform">
                <ShieldAlert className="w-5 h-5" />
              </div>
            </div>
            <p className="text-3xl font-bold mt-2 text-red-400 font-mono">{deniedCount}</p>
            <p className="text-xs text-slate-500 mt-1">Unrecognized or spoof attempts</p>
          </div>
        </div>

        {/* Visual Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-slate-900/60 backdrop-blur-xl rounded-2xl p-6 border border-slate-800/80 col-span-2 shadow-2xl relative overflow-hidden">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-white text-base flex items-center gap-2">
                  <Activity className="w-4 h-4 text-cyan-400" />
                  Real-Time Biometric Access Flow
                </h3>
                <p className="text-xs text-slate-400">Scan frequency grouped by chronological timestamp</p>
              </div>
              <button onClick={fetchData} className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white border border-slate-700 transition-colors">
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={areaData.length ? areaData : [{ time: 'Now', accesses: 0 }]}>
                  <defs>
                    <linearGradient id="colorAccess" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="time" stroke="#475569" fontSize={11} tickLine={false} />
                  <YAxis stroke="#475569" fontSize={11} tickLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', fontSize: '12px' }}
                    itemStyle={{ color: '#38bdf8' }}
                  />
                  <Area type="monotone" dataKey="accesses" stroke="#06b6d4" strokeWidth={2} fill="url(#colorAccess)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-slate-900/60 backdrop-blur-xl rounded-2xl p-6 border border-slate-800/80 shadow-2xl flex flex-col justify-between">
            <div>
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                Access Verification Ratio
              </h3>
              <p className="text-xs text-slate-400 mb-2">Granted vs Denials & Spoof flags</p>
            </div>
            <div className="h-44 w-full flex items-center justify-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} cx="50%" cy="50%" innerRadius={45} outerRadius={70} dataKey="value" stroke="none">
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '10px', fontSize: '12px' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-2 text-center text-xs font-mono font-medium pt-2 border-t border-slate-800">
              <div className="bg-emerald-500/10 text-emerald-400 py-1.5 rounded-lg border border-emerald-500/20">
                Granted: {grantedCount}
              </div>
              <div className="bg-red-500/10 text-red-400 py-1.5 rounded-lg border border-red-500/20">
                Denied: {deniedCount}
              </div>
            </div>
          </div>
        </div>

        {/* Directory & Activity Section */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* User Directory Column */}
          <div className="lg:col-span-7 bg-slate-900/60 backdrop-blur-xl rounded-2xl border border-slate-800/80 p-6 shadow-2xl flex flex-col h-[700px]">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Users className="w-5 h-5 text-cyan-400" />
                  Biometric Access Directory
                </h2>
                <p className="text-xs text-slate-400">Total authorized profiles enrolled in MongoDB</p>
              </div>

              {/* Filters */}
              <div className="flex items-center space-x-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-44">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search user..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-slate-950/80 border border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 transition-colors"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="bg-slate-950/80 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-cyan-500"
                >
                  <option value="all">All</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                </select>
              </div>
            </div>

            {/* User List */}
            <div className="overflow-y-auto space-y-3 pr-1 flex-1 scrollbar-thin scrollbar-thumb-slate-800">
              {filteredUsers.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-slate-500">
                  <Users className="w-10 h-10 mb-2 opacity-30" />
                  <p className="text-sm">No profiles match query</p>
                </div>
              ) : (
                filteredUsers.map((u) => {
                  return (
                    <div
                      key={u._id}
                      className="p-4 rounded-xl bg-slate-950/50 hover:bg-slate-950/80 border border-slate-800/80 hover:border-slate-700/80 transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 group"
                    >
                      <div className="flex items-center space-x-3 min-w-0">
                        {u.profile_image ? (
                          <img
                            src={`data:image/jpeg;base64,${u.profile_image}`}
                            alt={u.name}
                            className="w-12 h-12 rounded-xl object-cover border border-cyan-500/30 flex-none shadow-md"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-cyan-600 to-blue-600 flex items-center justify-center font-bold text-white text-lg flex-none shadow-md">
                            {u.name ? u.name[0].toUpperCase() : 'U'}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-white text-sm truncate">{u.name}</p>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono uppercase font-semibold border ${
                              u.admin_approved
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                : 'bg-amber-500/10 text-amber-400 border-amber-500/30 animate-pulse'
                            }`}>
                              {u.admin_approved ? 'Approved' : 'Pending'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 truncate mt-0.5">
                            {u.mobile} • {u.email || 'No Email'}
                          </p>
                          <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-1 font-mono">
                            <span className="flex items-center gap-1 text-cyan-400">
                              <Clock className="w-3 h-3" />
                              {u.allowed_start_time || '00:00'} - {u.allowed_end_time || '23:59'}
                            </span>
                            <span className="text-slate-500">•</span>
                            <span className="text-slate-400 truncate">
                              {u.purpose ? `For: ${u.purpose}` : 'Resident'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center space-x-2 self-end sm:self-center">
                        <button
                          onClick={() => setInspectUser(u)}
                          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-cyan-400 transition-colors border border-slate-700"
                          title="Inspect 7-angle Biometric Capture"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {!u.admin_approved && (
                          <button
                            onClick={() =>
                              setModalUser({
                                ...u,
                                newName: u.name,
                                expiry: 0,
                                startTime: u.allowed_start_time || '00:00',
                                endTime: u.allowed_end_time || '23:59'
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-all flex items-center space-x-1 shadow-md shadow-emerald-600/20"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Review</span>
                          </button>
                        )}

                        <button
                          onClick={() => handleDelete(u._id)}
                          className="p-2 rounded-lg bg-red-500/10 hover:bg-red-500 text-red-400 hover:text-white transition-all border border-red-500/20"
                          title="Purge Biometrics"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Live Activity Column */}
          <div className="lg:col-span-5 bg-slate-900/60 backdrop-blur-xl rounded-2xl border border-slate-800/80 p-6 shadow-2xl flex flex-col h-[700px]">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Activity className="w-5 h-5 text-emerald-400" />
                  Live Event Feed
                </h2>
                <p className="text-xs text-slate-400">Streamed via WebSocket socket.io client</p>
              </div>
              <div className="flex items-center space-x-2">
                {logs.length > 0 && (
                  <button
                    onClick={handleClearAllLogs}
                    className="px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500 text-red-400 hover:text-white border border-red-500/20 text-xs font-semibold flex items-center gap-1 transition-all"
                    title="Clear All Logs"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear All</span>
                  </button>
                )}
                <button
                  onClick={exportLogsCSV}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-all"
                  title="Export access events as CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            {/* Logs List */}
            <div className="overflow-y-auto space-y-2.5 pr-1 flex-1 scrollbar-thin scrollbar-thumb-slate-800 font-mono">
              {logs.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-slate-500">
                  <Activity className="w-10 h-10 mb-2 opacity-30" />
                  <p className="text-xs">No activity logs recorded yet</p>
                </div>
              ) : (
                logs.map((l) => {
                  const isGranted = l.access_status?.includes('Granted');
                  const isPanic = l.access_status?.includes('PANIC') || l.access_status?.includes('LOCKDOWN') || l.access_status?.includes('EMERGENCY') || l.access_status?.includes('THREAT');
                  const hasImageSnap = typeof l.snapshot === 'string' && l.snapshot.startsWith('data:image/');

                  return (
                    <div
                      key={l._id}
                      className={`p-3 rounded-xl border transition-all group relative flex items-center justify-between gap-3 ${
                        isPanic
                          ? 'bg-red-950/40 border-red-500/50 animate-pulse text-red-200'
                          : isGranted
                          ? 'bg-slate-950/60 border-slate-800/80 text-slate-300'
                          : 'bg-amber-950/20 border-amber-500/30 text-amber-200'
                      }`}
                    >
                      {hasImageSnap && (
                        <img
                          src={l.snapshot}
                          alt="Capture"
                          onClick={() => setPreviewSnapshot({ src: l.snapshot, title: l.access_status, time: new Date(l.createdAt).toLocaleString() })}
                          className="w-12 h-10 rounded-lg object-cover border border-red-500/50 cursor-pointer hover:scale-105 transition-transform flex-none"
                          title="Click to inspect threat snapshot"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-bold text-white truncate max-w-[170px]">
                            {l.user_name || 'Anonymous User'}
                          </span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                              isPanic
                                ? 'bg-red-600 text-white'
                                : isGranted
                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                            }`}
                          >
                            {l.access_status}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(l.createdAt).toLocaleTimeString()} • {new Date(l.createdAt).toLocaleDateString()}
                        </p>
                      </div>

                      {/* Delete Single Log Button */}
                      <button
                        onClick={(e) => handleDeleteLog(l._id, e)}
                        className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg bg-red-500/20 hover:bg-red-600 text-red-300 hover:text-white transition-all self-center border border-red-500/30"
                        title="Delete this log record"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Inspect 7-Angle Biometrics Modal */}
      {inspectUser && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 z-[70] animate-fadeIn">
          <div className="bg-slate-900 border border-slate-700/80 rounded-2xl max-w-2xl w-full p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setInspectUser(null)}
              className="absolute top-5 right-5 text-slate-400 hover:text-white p-1 rounded-lg bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center space-x-3 mb-4">
              <Eye className="w-6 h-6 text-cyan-400" />
              <div>
                <h3 className="text-lg font-bold text-white">Biometric Facial Audit: {inspectUser.name}</h3>
                <p className="text-xs text-slate-400">Inspecting 128-D vector references and multi-angle camera dataset</p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
              {Object.entries(JSON.parse(inspectUser.images_json || '{}')).map(([angle, b64]) => (
                <div key={angle} className="bg-slate-950 p-2 rounded-xl border border-slate-800 text-center">
                  <img
                    src={`data:image/jpeg;base64,${b64}`}
                    alt={angle}
                    className="w-full h-24 rounded-lg object-cover border border-slate-700 mb-1.5"
                  />
                  <p className="text-[10px] text-cyan-400 font-mono uppercase font-bold">{angle}</p>
                </div>
              ))}
            </div>

            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800/80 space-y-2 text-xs font-mono">
              <div className="flex justify-between text-slate-400">
                <span>Vector Dimension:</span>
                <span className="text-white">128-D Float32Array</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Registered Mobile:</span>
                <span className="text-white">{inspectUser.mobile}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Access Window:</span>
                <span className="text-emerald-400">{inspectUser.allowed_start_time} - {inspectUser.allowed_end_time}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Approval & Policy Modal */}
      {modalUser && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 z-[70] animate-fadeIn">
          <div className="bg-slate-900 border border-slate-700/80 rounded-2xl max-w-3xl w-full p-8 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
              <div className="flex items-center space-x-3">
                <SlidersHorizontal className="w-6 h-6 text-cyan-400" />
                <div>
                  <h3 className="text-xl font-bold text-white">Enrollment Review & Policy Configuration</h3>
                  <p className="text-xs text-slate-400">Verify identity before authorizing biometric access token</p>
                </div>
              </div>
              <button
                onClick={() => setModalUser(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-6">
              {/* User Metadata */}
              <div className="space-y-4">
                <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 space-y-3">
                  <div>
                    <span className="text-slate-500 text-xs uppercase font-semibold">Candidate Name</span>
                    <p className="font-bold text-white text-base">{modalUser.name}</p>
                  </div>
                  <div>
                    <span className="text-slate-500 text-xs uppercase font-semibold">Contact</span>
                    <p className="text-sm text-slate-300 font-mono">{modalUser.mobile} • {modalUser.email || 'N/A'}</p>
                  </div>
                  <div>
                    <span className="text-slate-500 text-xs uppercase font-semibold">Purpose of Access</span>
                    <p className="text-sm text-cyan-400 font-medium">{modalUser.purpose || 'General Visitor'}</p>
                  </div>
                  <div>
                    <span className="text-slate-500 text-xs uppercase font-semibold">Address</span>
                    <p className="text-xs text-slate-400">{modalUser.address || 'Not Provided'}</p>
                  </div>
                </div>
              </div>

              {/* Policy Settings */}
              <div className="bg-slate-950/80 p-5 rounded-xl border border-slate-800/80 space-y-4">
                <h4 className="font-bold text-cyan-400 text-sm flex items-center gap-1.5">
                  <Lock className="w-4 h-4" />
                  Define Time & Expiry Policy
                </h4>

                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-semibold">Authorized Full Name</label>
                  <input
                    value={modalUser.newName}
                    onChange={(e) => setModalUser({ ...modalUser, newName: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-semibold">Biometric Expiration</label>
                  <select
                    value={modalUser.expiry}
                    onChange={(e) => setModalUser({ ...modalUser, expiry: parseInt(e.target.value) })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                  >
                    <option value={0}>Permanent Resident (No Expiry)</option>
                    <option value={60}>Visitor Pass (1 Hour)</option>
                    <option value={1440}>Contractor Pass (24 Hours)</option>
                    <option value={10080}>Temporary Pass (7 Days)</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 font-semibold">Allowed Start</label>
                    <input
                      type="time"
                      value={modalUser.startTime}
                      onChange={(e) => setModalUser({ ...modalUser, startTime: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm text-white focus:outline-none focus:border-cyan-500 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 font-semibold">Allowed End</label>
                    <input
                      type="time"
                      value={modalUser.endTime}
                      onChange={(e) => setModalUser({ ...modalUser, endTime: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm text-white focus:outline-none focus:border-cyan-500 font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 7-Angle Biometric Gallery */}
            <div className="mb-6">
              <span className="text-xs uppercase font-semibold text-slate-400 mb-3 block">
                Biometric Registration Angles (7 Captures)
              </span>
              <div className="flex overflow-x-auto space-x-3 pb-2 scrollbar-thin scrollbar-thumb-slate-700">
                {Object.entries(JSON.parse(modalUser.images_json || '{}')).map(([angle, b64]) => (
                  <div key={angle} className="text-center flex-none">
                    <img
                      src={`data:image/jpeg;base64,${b64}`}
                      alt={angle}
                      className="w-20 h-20 rounded-xl object-cover border-2 border-slate-700 shadow-md"
                    />
                    <p className="text-[9px] text-cyan-400 mt-1 font-mono uppercase font-bold">{angle}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex justify-end space-x-3 border-t border-slate-800 pt-5">
              <button
                onClick={() => setModalUser(null)}
                className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-sm transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleApprove}
                className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-bold text-sm shadow-lg shadow-cyan-500/25 transition-all flex items-center space-x-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Authorize & Grant Access</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Threat Snapshot Lightbox Modal */}
      {previewSnapshot && (
        <div
          className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 z-[80]"
          onClick={() => setPreviewSnapshot(null)}
        >
          <div
            className="bg-slate-900 border border-red-500/50 rounded-2xl max-w-md w-full p-5 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setPreviewSnapshot(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center space-x-2 mb-3">
              <ShieldAlert className="w-5 h-5 text-red-400" />
              <h3 className="font-bold text-white text-sm uppercase tracking-wide">{previewSnapshot.title}</h3>
            </div>
            <img
              src={previewSnapshot.src}
              alt="Threat Snapshot Preview"
              className="w-full rounded-xl border border-slate-700 shadow-lg mb-3"
            />
            <p className="text-xs text-slate-400 font-mono">{previewSnapshot.time}</p>
          </div>
        </div>
      )}
    </div>
  );
}
