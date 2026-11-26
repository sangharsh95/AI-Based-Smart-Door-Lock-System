import React, { useEffect, useState, useRef, useMemo } from 'react';
import axios from 'axios';
import { API_URL } from '../config';
import { io } from 'socket.io-client';
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import {
  ShieldAlert, Users, Activity, Lock, Unlock,
  Search, Download, Trash2, CheckCircle2, Clock,
  AlertTriangle, RefreshCw, LogOut, Radio, Eye,
  X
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
          message: `Multiple faces detected at the door - access denied. (${time})`,
          label: 'INTRUSION ATTEMPT',
          color: 'orange',
          snapshot
        });
      } else if (status.includes('Aggressive') || status.includes('Expression')) {
        setThreatAlert({
          type: 'AGGRESSIVE',
          message: `${status.replace('THREAT DETECTED - ', '')} - access denied. (${time})`,
          label: 'WARNING: THREAT EXPRESSION',
          color: 'orange',
          snapshot
        });
      } else {
        setPanicMode(true);
        audioRef.current.loop = true;
        audioRef.current.play().catch(() => console.log('Audio autoplay blocked'));
        setThreatAlert({
          type: 'COERCION',
          message: `Duress / coercion detected - silent panic alarm active. (${time})`,
          label: 'SILENT PANIC ALARM',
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
      
      {/* Threat Alert Banner */}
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
                <p className="text-xs text-red-200 mt-0.5">Silent unlock granted - person may be under duress. Verify on-site immediately.</p>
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

      {/* Default panic banner */}
      {panicMode && !threatAlert && (
        <div className="fixed top-0 left-0 right-0 bg-red-600/95 backdrop-blur-md text-white py-3 px-6 z-50 flex items-center justify-between shadow-2xl border-b border-red-400 animate-pulse">
          <div className="flex items-center space-x-3">
            <ShieldAlert className="w-7 h-7 text-white animate-bounce" />
            <div>
              <p className="font-extrabold tracking-wider text-lg uppercase">Emergency Alert: Duress / Coercion Detected</p>
              <p className="text-xs text-red-100 font-mono">Silent panic alert triggered. Check camera feed and logs.</p>
            </div>
          </div>
          <button onClick={dismissPanic} className="bg-black/30 hover:bg-black/50 px-5 py-2 rounded-lg text-sm font-semibold border border-white/20 transition-all">
            Acknowledge &amp; Mute Alarm
          </button>
        </div>
      )}

      {/* Navigation Header */}
      <header className="sticky top-0 z-40 bg-slate-950 border-b border-slate-800 px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center">
              <Lock className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="font-bold text-lg text-white">SmartLock Admin</h1>
              <p className="text-xs text-slate-400">
                Connected • Uptime: <span className="font-mono text-slate-300">{systemUptime}</span>
              </p>
            </div>
          </div>

          {/* Quick Action Bar */}
          <div className="flex items-center space-x-2.5 w-full md:w-auto justify-end">
            <div className={`px-3 py-1.5 rounded-lg flex items-center space-x-2 border ${
              doorStatus === 'UNLOCKED'
                ? 'bg-emerald-950/60 border-emerald-700 text-emerald-400'
                : doorStatus === 'LOCKDOWN'
                ? 'bg-red-950/60 border-red-700 text-red-400'
                : 'bg-slate-900 border-slate-800 text-slate-300'
            }`}>
              {doorStatus === 'UNLOCKED' ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4 text-slate-400" />}
              <span className="text-xs font-mono font-semibold">DOOR: {doorStatus}</span>
            </div>

            <button
              onClick={() => triggerRemoteUnlock('unlock')}
              disabled={remoteLoading}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs flex items-center space-x-1.5 disabled:opacity-50"
            >
              <Radio className={`w-3.5 h-3.5 ${remoteLoading ? 'animate-spin' : ''}`} />
              <span>Remote Unlock</span>
            </button>

            <button
              onClick={() => triggerRemoteUnlock('lockdown')}
              className="px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white border border-red-800 text-xs font-medium"
              title="Emergency Lockdown"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => { localStorage.removeItem('adminToken'); setToken(null); }}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 hover:text-white"
              title="Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        
        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl bg-slate-900 border border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">Registered Users</span>
              <Users className="w-4 h-4 text-slate-400" />
            </div>
            <p className="text-2xl font-bold mt-2 text-white font-mono">{users.length}</p>
            <p className="text-xs text-slate-500 mt-1">
              {users.filter(u => u.admin_approved).length} approved
            </p>
          </div>

          <div className="p-5 rounded-xl bg-slate-900 border border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">Pending Approval</span>
              <Clock className="w-4 h-4 text-amber-400" />
            </div>
            <p className="text-2xl font-bold mt-2 text-amber-400 font-mono">
              {users.filter(u => !u.admin_approved).length}
            </p>
            <p className="text-xs text-slate-500 mt-1">Waiting for review</p>
          </div>

          <div className="p-5 rounded-xl bg-slate-900 border border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">Access Logs</span>
              <Activity className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="text-2xl font-bold mt-2 text-white font-mono">{logs.length}</p>
            <p className="text-xs text-emerald-400 mt-1">
              {grantedCount} granted
            </p>
          </div>

          <div className="p-5 rounded-xl bg-slate-900 border border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">Denied / Alerts</span>
              <ShieldAlert className="w-4 h-4 text-red-400" />
            </div>
            <p className="text-2xl font-bold mt-2 text-red-400 font-mono">{deniedCount}</p>
            <p className="text-xs text-slate-500 mt-1">Blocked or threat events</p>
          </div>
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-slate-900 rounded-xl p-5 border border-slate-800 col-span-2">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-semibold text-white text-base">Access Activity</h3>
                <p className="text-xs text-slate-400">Hourly scan count</p>
              </div>
              <button onClick={fetchData} className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white border border-slate-700">
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={areaData.length ? areaData : [{ time: 'Now', accesses: 0 }]}>
                  <defs>
                    <linearGradient id="colorAccess" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="time" stroke="#475569" fontSize={11} tickLine={false} />
                  <YAxis stroke="#475569" fontSize={11} tickLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px', fontSize: '12px' }}
                    itemStyle={{ color: '#60a5fa' }}
                  />
                  <Area type="monotone" dataKey="accesses" stroke="#3b82f6" strokeWidth={2} fill="url(#colorAccess)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-slate-900 rounded-xl p-5 border border-slate-800 flex flex-col justify-between">
            <div>
              <h3 className="font-semibold text-white text-base">Access Summary</h3>
              <p className="text-xs text-slate-400 mb-2">Granted vs denied attempts</p>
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
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px', fontSize: '12px' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-2 text-center text-xs font-mono pt-2 border-t border-slate-800">
              <div className="bg-emerald-950/50 text-emerald-400 py-1.5 rounded-lg border border-emerald-900">
                Granted: {grantedCount}
              </div>
              <div className="bg-red-950/50 text-red-400 py-1.5 rounded-lg border border-red-900">
                Denied: {deniedCount}
              </div>
            </div>
          </div>
        </div>

        {/* Users & Logs Section */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* User Directory Column */}
          <div className="lg:col-span-7 bg-slate-900 rounded-xl border border-slate-800 p-5 flex flex-col h-[700px]">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="text-base font-semibold text-white">Registered Users</h2>
                <p className="text-xs text-slate-400">Manage approved and pending users</p>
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
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-blue-500"
                >
                  <option value="all">All</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                </select>
              </div>
            </div>

            {/* User List */}
            <div className="overflow-y-auto space-y-2.5 pr-1 flex-1 scrollbar-thin scrollbar-thumb-slate-800">
              {filteredUsers.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-slate-500">
                  <Users className="w-8 h-8 mb-2 opacity-40" />
                  <p className="text-sm">No users found</p>
                </div>
              ) : (
                filteredUsers.map((u) => {
                  return (
                    <div
                      key={u._id}
                      className="p-3.5 rounded-lg bg-slate-950 hover:bg-slate-950/80 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                    >
                      <div className="flex items-center space-x-3 min-w-0">
                        {u.profile_image ? (
                          <img
                            src={`data:image/jpeg;base64,${u.profile_image}`}
                            alt={u.name}
                            className="w-11 h-11 rounded-lg object-cover border border-slate-700 flex-none"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-white text-base flex-none">
                            {u.name ? u.name[0].toUpperCase() : 'U'}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-white text-sm truncate">{u.name}</p>
                            <span className={`text-[10px] px-2 py-0.5 rounded font-mono uppercase font-semibold border ${
                              u.admin_approved
                                ? 'bg-emerald-950/60 text-emerald-400 border-emerald-800'
                                : 'bg-amber-950/60 text-amber-400 border-amber-800'
                            }`}>
                              {u.admin_approved ? 'Approved' : 'Pending'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 truncate mt-0.5">
                            {u.mobile} • {u.email || 'No Email'}
                          </p>
                          <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-1 font-mono">
                            <span className="text-slate-300">
                              {u.allowed_start_time || '00:00'} - {u.allowed_end_time || '23:59'}
                            </span>
                            <span className="text-slate-600">•</span>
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
                          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700"
                          title="View captured face angles"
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
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs flex items-center space-x-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Review</span>
                          </button>
                        )}

                        <button
                          onClick={() => handleDelete(u._id)}
                          className="p-2 rounded-lg bg-red-950/40 hover:bg-red-600 text-red-400 hover:text-white border border-red-900"
                          title="Delete user"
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
          <div className="lg:col-span-5 bg-slate-900 rounded-xl border border-slate-800 p-5 flex flex-col h-[700px]">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-base font-semibold text-white">Recent Access Logs</h2>
                <p className="text-xs text-slate-400">Live updates from door scanner</p>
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
                      className={`p-3 rounded-lg border group relative flex items-center justify-between gap-3 ${
                        isPanic
                          ? 'bg-red-950/40 border-red-800 text-red-200'
                          : isGranted
                          ? 'bg-slate-950 border-slate-800 text-slate-300'
                          : 'bg-amber-950/20 border-amber-800/60 text-amber-200'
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

      {/* Inspect Face Angles Modal */}
      {inspectUser && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-[70]">
          <div className="bg-slate-900 border border-slate-700 rounded-xl max-w-2xl w-full p-6 relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setInspectUser(null)}
              className="absolute top-5 right-5 text-slate-400 hover:text-white p-1 rounded-lg bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="mb-4">
              <h3 className="text-lg font-semibold text-white">Captured Face Angles: {inspectUser.name}</h3>
              <p className="text-xs text-slate-400">7-angle registration photos saved for face matching</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
              {Object.entries(JSON.parse(inspectUser.images_json || '{}')).map(([angle, b64]) => (
                <div key={angle} className="bg-slate-950 p-2 rounded-lg border border-slate-800 text-center">
                  <img
                    src={`data:image/jpeg;base64,${b64}`}
                    alt={angle}
                    className="w-full h-24 rounded object-cover border border-slate-700 mb-1.5"
                  />
                  <p className="text-[10px] text-slate-300 font-mono uppercase">{angle}</p>
                </div>
              ))}
            </div>

            <div className="bg-slate-950 p-4 rounded-lg border border-slate-800 space-y-2 text-xs font-mono">
              <div className="flex justify-between text-slate-400">
                <span>Face Embedding:</span>
                <span className="text-white">128 values</span>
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

      {/* User Approval Modal */}
      {modalUser && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-[70]">
          <div className="bg-slate-900 border border-slate-700 rounded-xl max-w-3xl w-full p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
              <div>
                <h3 className="text-lg font-semibold text-white">Approve User Access</h3>
                <p className="text-xs text-slate-400">Verify details and set access schedule</p>
              </div>
              <button
                onClick={() => setModalUser(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
              {/* User Details */}
              <div className="space-y-4">
                <div className="p-4 bg-slate-950 rounded-lg border border-slate-800 space-y-3">
                  <div>
                    <span className="text-slate-500 text-xs uppercase font-medium">Name</span>
                    <p className="font-semibold text-white text-base">{modalUser.name}</p>
                  </div>
                  <div>
                    <span className="text-slate-500 text-xs uppercase font-medium">Contact</span>
                    <p className="text-sm text-slate-300 font-mono">{modalUser.mobile} • {modalUser.email || 'N/A'}</p>
                  </div>
                  <div>
                    <span className="text-slate-500 text-xs uppercase font-medium">Purpose</span>
                    <p className="text-sm text-blue-400 font-medium">{modalUser.purpose || 'General Visitor'}</p>
                  </div>
                  <div>
                    <span className="text-slate-500 text-xs uppercase font-medium">Address</span>
                    <p className="text-xs text-slate-400">{modalUser.address || 'Not Provided'}</p>
                  </div>
                </div>
              </div>

              {/* Access Schedule */}
              <div className="bg-slate-950 p-4 rounded-lg border border-slate-800 space-y-4">
                <h4 className="font-semibold text-slate-200 text-sm">
                  Time &amp; Expiry Settings
                </h4>

                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-medium">Display Name</label>
                  <input
                    value={modalUser.newName}
                    onChange={(e) => setModalUser({ ...modalUser, newName: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-medium">Access Expiry</label>
                  <select
                    value={modalUser.expiry}
                    onChange={(e) => setModalUser({ ...modalUser, expiry: parseInt(e.target.value) })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value={0}>Permanent (No Expiry)</option>
                    <option value={60}>1 Hour</option>
                    <option value={1440}>24 Hours</option>
                    <option value={10080}>7 Days</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 font-medium">Start Time</label>
                    <input
                      type="time"
                      value={modalUser.startTime}
                      onChange={(e) => setModalUser({ ...modalUser, startTime: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm text-white focus:outline-none focus:border-blue-500 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 font-medium">End Time</label>
                    <input
                      type="time"
                      value={modalUser.endTime}
                      onChange={(e) => setModalUser({ ...modalUser, endTime: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm text-white focus:outline-none focus:border-blue-500 font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Captured Angles */}
            <div className="mb-6">
              <span className="text-xs uppercase font-medium text-slate-400 mb-3 block">
                Captured Face Angles
              </span>
              <div className="flex overflow-x-auto space-x-3 pb-2 scrollbar-thin scrollbar-thumb-slate-700">
                {Object.entries(JSON.parse(modalUser.images_json || '{}')).map(([angle, b64]) => (
                  <div key={angle} className="text-center flex-none">
                    <img
                      src={`data:image/jpeg;base64,${b64}`}
                      alt={angle}
                      className="w-20 h-20 rounded-lg object-cover border border-slate-700"
                    />
                    <p className="text-[9px] text-slate-400 mt-1 font-mono uppercase">{angle}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex justify-end space-x-3 border-t border-slate-800 pt-4">
              <button
                onClick={() => setModalUser(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-sm"
              >
                Cancel
              </button>
              <button
                onClick={handleApprove}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm flex items-center space-x-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Approve &amp; Save</span>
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
