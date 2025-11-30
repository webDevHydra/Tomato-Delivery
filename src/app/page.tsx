"use client";

import React, { useEffect, useState, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Bike,
  User,
  Moon,
  Sun,
  MapPin,
  Clock,
  Package,
  Check,
  X,
  LogOut,
  DollarSign,
  TrendingUp,
  Navigation
} from "lucide-react";
import { io, Socket } from "socket.io-client";

type DeliveryUser = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  vehicleNumber?: string;
};

type DeliveryOrder = {
  id: string;
  restaurantId: string;
  restaurantName: string;
  items: Array<{ id: string; name: string; quantity: number; price: number }>;
  total: number;
  status:
    | "pending"
    | "accepted"
    | "preparing"
    | "ready"
    | "picked_up"
    | "delivered"
    | "cancelled";
  createdAt: string;
  deliveryAddress: string;
  customerId: string;
  customerName: string;
  deliveryPartnerId?: string | null;
};

const SOCKET_URL = "http://localhost:4000";
const API_BASE = "http://localhost:4000";

export default function DeliveryApp() {
  const [darkMode, setDarkMode] = useState(false);
  const [user, setUser] = useState<DeliveryUser | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [availableOrders, setAvailableOrders] = useState<DeliveryOrder[]>([]);
  const [activeDeliveries, setActiveDeliveries] = useState<DeliveryOrder[]>([]);
  const [completedDeliveries, setCompletedDeliveries] = useState<DeliveryOrder[]>([]);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [activeTab, setActiveTab] = useState<"available" | "active" | "history">("available");
  const [earnings, setEarnings] = useState<number>(0);

  const [authForm, setAuthForm] = useState({
    name: "",
    email: "",
    phone: "",
    vehicleNumber: "",
    password: ""
  });

  // ---------- helpers ----------
  const getSavedUser = useCallback((): DeliveryUser | null => {
    const s = localStorage.getItem("delivery_user");
    if (!s) return null;
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  }, []);

  const persistUser = useCallback((u: DeliveryUser | null) => {
    if (u) localStorage.setItem("delivery_user", JSON.stringify(u));
    else localStorage.removeItem("delivery_user");
    setUser(u);
  }, []);

  const persistActive = useCallback((arr: DeliveryOrder[]) => {
    localStorage.setItem("delivery_active", JSON.stringify(arr));
    setActiveDeliveries(arr);
  }, []);

  const persistCompleted = useCallback((arr: DeliveryOrder[]) => {
    localStorage.setItem("delivery_completed", JSON.stringify(arr));
    setCompletedDeliveries(arr);
  }, []);

  // join delivery room helper (ensures join even if socket not connected yet)
  const joinDeliveryRoom = useCallback(
    (sock: Socket | null, u?: DeliveryUser | null) => {
      const who = u || getSavedUser();
      if (!who || !sock) return;
      const doJoin = () => {
        if (!sock) return;
        try {
          sock.emit("join", { type: "delivery", id: who.id });
          sock.emit("join-room", { type: "delivery", id: who.id }); // alias
          console.log("[DELIVERY SOCKET] emit join for delivery:", who.id);
        } catch (e) {
          console.warn("[DELIVERY SOCKET] join emit error", e);
        }
      };

      if (sock.connected) doJoin();
      else {
        // wait for connect
        const onConnect = () => {
          doJoin();
          sock.off("connect", onConnect);
        };
        sock.on("connect", onConnect);
      }
    },
    [getSavedUser]
  );

  // ---------- init: socket + fetch initial available orders ----------
  useEffect(() => {
    // restore state
    const savedUser = localStorage.getItem("delivery_user");
    const savedActive = localStorage.getItem("delivery_active");
    const savedCompleted = localStorage.getItem("delivery_completed");
    const savedTheme = localStorage.getItem("delivery_theme");
    const savedEarnings = localStorage.getItem("delivery_earnings");

    if (savedUser) setUser(JSON.parse(savedUser));
    if (savedActive) setActiveDeliveries(JSON.parse(savedActive));
    if (savedCompleted) setCompletedDeliveries(JSON.parse(savedCompleted));
    if (savedTheme) setDarkMode(savedTheme === "dark");
    if (savedEarnings) setEarnings(parseFloat(savedEarnings || "0") || 0);

    // connect socket
    const s = io(SOCKET_URL, { transports: ["websocket", "polling"], autoConnect: true });
    setSocket(s);

    s.on("connect", () => {
      console.log("[DELIVERY SOCKET] connected", s.id);
      // join room if logged in
      const u = getSavedUser();
      if (u) joinDeliveryRoom(s, u);
    });

    // handle ready-for-pickup event(s)
    s.on("order_ready_for_pickup", (order: DeliveryOrder) => {
      console.log("[DELIVERY SOCKET] event order_ready_for_pickup", order?.id);
      if (order && order.status === "ready" && !order.deliveryPartnerId) {
        setAvailableOrders(prev => (prev.find(o => o.id === order.id) ? prev : [order, ...prev]));
      }
    });

    // accept multiple possible names
    s.on("order_status_updated", (order: DeliveryOrder) => {
      console.log("[DELIVERY SOCKET] event order_status_updated", order?.id, order?.status, "dp:", order?.deliveryPartnerId);
      // if order becomes ready
      if (order.status === "ready" && !order.deliveryPartnerId) {
        setAvailableOrders(prev => (prev.find(o => o.id === order.id) ? prev : [order, ...prev]));
      } else {
        // remove if not eligible
        setAvailableOrders(prev => prev.filter(o => o.id !== order.id));
      }

      // if assigned to someone else remove from available
      const me = getSavedUser();
      if (order.deliveryPartnerId && (!me || order.deliveryPartnerId !== me.id)) {
        setAvailableOrders(prev => prev.filter(o => o.id !== order.id));
      }

      // move to active/completed lists if relevant for me
      const me2 = getSavedUser();
      if (me2 && order.deliveryPartnerId === me2.id) {
        if (order.status === "picked_up" || order.status === "accepted" || order.status === "preparing") {
          // ensure in active
          setActiveDeliveries(prev => {
            const found = prev.find(o => o.id === order.id);
            if (found) return prev.map(o => (o.id === order.id ? order : o));
            const updated = [order, ...prev];
            localStorage.setItem("delivery_active", JSON.stringify(updated));
            return updated;
          });
        } else if (order.status === "delivered" || order.status === "cancelled") {
          // move to completed
          setActiveDeliveries(prev => prev.filter(o => o.id !== order.id));
          setCompletedDeliveries(prev => {
            const updated = [order, ...prev];
            localStorage.setItem("delivery_completed", JSON.stringify(updated));
            return updated;
          });
        }
      }
    });

    // support other server naming variants
    s.on("order:update", (order: DeliveryOrder) => {
      console.log("[DELIVERY SOCKET] event order:update", order?.id);
      // re-use the same handler logic by emitting a synthetic order_status_updated locally
      try { s.emit("noop"); } catch {}
      // run the same local logic by calling the same code path: simply call the handler above via reusing the event
      // easier: call the logic manually:
      if (order) {
        if (order.status === "ready" && !order.deliveryPartnerId) {
          setAvailableOrders(prev => (prev.find(o => o.id === order.id) ? prev : [order, ...prev]));
        } else {
          setAvailableOrders(prev => prev.filter(o => o.id !== order.id));
        }
      }
    });

    // fallback logging for other names
    s.on("order_ready", (o) => console.log("[DELIVERY SOCKET] fallback order_ready", o?.id));
    s.on("new_order", (o) => console.log("[DELIVERY SOCKET] new_order", o?.id));

    // fetch initial available orders so we do not miss ones that became ready earlier
    (async () => {
      try {
        const resp = await fetch(`${API_BASE}/delivery/available`);
        if (!resp.ok) {
          console.warn("[DELIVERY] failed to fetch /delivery/available", resp.status);
          return;
        }
        const list: DeliveryOrder[] = await resp.json();
        if (Array.isArray(list) && list.length > 0) {
          console.log("[DELIVERY] fetched available orders:", list.length);
          // server might send oldest-first — ensure newest first in UI
          setAvailableOrders(list.slice().reverse());
        } else {
          console.log("[DELIVERY] no available orders on initial fetch");
        }
      } catch (err) {
        console.error("[DELIVERY] error fetching available orders", err);
      }
    })();

    s.on("disconnect", (reason) => {
      console.log("[DELIVERY SOCKET] disconnected", reason);
    });

    return () => {
      try {
        s.disconnect();
      } catch {}
      setSocket(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // run once

  // persist theme/earnings/active/completed
  useEffect(() => {
    localStorage.setItem("delivery_theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem("delivery_earnings", String(earnings || 0));
  }, [earnings]);

  useEffect(() => {
    localStorage.setItem("delivery_active", JSON.stringify(activeDeliveries));
  }, [activeDeliveries]);

  useEffect(() => {
    localStorage.setItem("delivery_completed", JSON.stringify(completedDeliveries));
  }, [completedDeliveries]);

  // ---------- auth helpers ----------
  const saveAndJoinUser = useCallback(
    (u: DeliveryUser) => {
      persistUser(u);
      // ensure socket exists and then join (helper handles race)
      joinDeliveryRoom(socket, u);
      // after login, fetch latest available orders (not rely only on socket events)
      (async () => {
        try {
          const resp = await fetch(`${API_BASE}/delivery/available`);
          if (!resp.ok) {
            console.warn("[DELIVERY] failed to fetch available orders after login", resp.status);
            return;
          }
          const list: DeliveryOrder[] = await resp.json();
          if (Array.isArray(list)) {
            setAvailableOrders(list.slice().reverse());
            console.log("[DELIVERY] refetched available orders after login:", list.length);
          }
        } catch (err) {
          console.error("[DELIVERY] error fetching available orders after login", err);
        }
      })();
    },
    [joinDeliveryRoom, persistUser]
  );

  const handleAuth = (e: React.FormEvent) => {
    e.preventDefault();
    if (authMode === "signup") {
      const newUser: DeliveryUser = {
        id: Date.now().toString(),
        name: authForm.name,
        email: authForm.email,
        phone: authForm.phone,
        vehicleNumber: authForm.vehicleNumber
      };
      saveAndJoinUser(newUser);
      setShowAuth(false);
      setAuthForm({ name: "", email: "", phone: "", vehicleNumber: "", password: "" });
    } else {
      const newUser: DeliveryUser = {
        id: Date.now().toString(),
        name: authForm.email.split("@")[0],
        email: authForm.email,
        phone: authForm.phone || "1234567890",
        vehicleNumber: authForm.vehicleNumber || "MH01AB1234"
      };
      saveAndJoinUser(newUser);
      setShowAuth(false);
      setAuthForm({ name: "", email: "", phone: "", vehicleNumber: "", password: "" });
    }
  };

  const handleLogout = () => {
    const me = getSavedUser();
    if (socket && me) {
      try {
        socket.emit("leave", { type: "delivery", id: me.id }); // harmless if server ignores
      } catch {}
    }
    persistUser(null);
    setAvailableOrders([]);
    persistActive([]);
    persistCompleted([]);
    setEarnings(0);
  };

  // ---------- accept & complete delivery ----------
  const acceptOrder = async (order: DeliveryOrder) => {
    const me = getSavedUser();
    if (!me || !socket) {
      console.warn("[DELIVERY] cannot accept order - not logged in or no socket");
      return;
    }

    // prefer server flow: emit delivery_accepted (server has handler)
    try {
      // local optimistic update: remove from available & add to active
      setAvailableOrders(prev => prev.filter(o => o.id !== order.id));
      const updatedOrder: DeliveryOrder = { ...order, status: "picked_up", deliveryPartnerId: me.id };

      const newActive = [updatedOrder, ...activeDeliveries];
      persistActive(newActive);

      // emit both for compatibility
      socket.emit("delivery_accepted", { orderId: order.id, deliveryPartnerId: me.id });
      socket.emit("order_status_updated", updatedOrder);
      console.log("[DELIVERY] emitted delivery_accepted and order_status_updated for", order.id);
    } catch (err) {
      console.error("[DELIVERY] acceptOrder emit error", err);
    }
  };

  const completeDelivery = (orderId: string) => {
    const me = getSavedUser();
    if (!me || !socket) {
      console.warn("[DELIVERY] cannot complete - missing socket or user");
      return;
    }
    const o = activeDeliveries.find(x => x.id === orderId);
    if (!o) return;

    const updated: DeliveryOrder = { ...o, status: "delivered" };

    // move from active -> completed
    const newActive = activeDeliveries.filter(x => x.id !== orderId);
    persistActive(newActive);

    const newCompleted = [updated, ...completedDeliveries];
    persistCompleted(newCompleted);

    // earnings
    setEarnings(prev => {
      const nv = prev + 40;
      localStorage.setItem("delivery_earnings", String(nv));
      return nv;
    });

    // notify server
    try {
      socket.emit("order_status_updated", updated);
      console.log("[DELIVERY] emitted order_status_updated (delivered) for", orderId);
    } catch (err) {
      console.error("[DELIVERY] completeDelivery emit error", err);
    }
  };

  const getTodayEarnings = () => {
    const today = new Date().toDateString();
    return completedDeliveries.filter(d => new Date(d.createdAt).toDateString() === today).length * 40;
  };

  const getTodayDeliveries = () => {
    const today = new Date().toDateString();
    return completedDeliveries.filter(d => new Date(d.createdAt).toDateString() === today).length;
  };

  // ---------- UI (keeps existing look + behaviour) ----------
  return (
    <div className={darkMode ? "dark" : ""}>
      <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-cyan-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors duration-500">
        {/* Header */}
        <motion.header initial={{ y: -100 }} animate={{ y: 0 }} className="sticky top-0 z-50 bg-white/80 dark:bg-gray-800/80 backdrop-blur-xl border-b border-blue-200 dark:border-gray-700 shadow-lg">
          <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
            <motion.div whileHover={{ scale: 1.05 }} className="flex items-center gap-3">
              <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-cyan-600 rounded-2xl flex items-center justify-center shadow-lg">
                <Bike className="w-7 h-7 text-white" />
              </div>
              <div>
                <h1 className="font-black text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-cyan-600 dark:from-blue-400 dark:to-cyan-400">Tomato</h1>
                <p className="text-xs text-gray-500 dark:text-gray-400">Delivery Partner</p>
              </div>
            </motion.div>

            <div className="flex items-center gap-3">
              <motion.button whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={() => setDarkMode(!darkMode)} className="p-2.5 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-all">
                {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </motion.button>

              {user && (
                <motion.div whileHover={{ scale: 1.05 }} className="flex items-center gap-2 bg-gradient-to-r from-green-500 to-emerald-600 text-white px-4 py-2 rounded-xl shadow-lg">
                  <DollarSign className="w-4 h-4" />
                  <span className="text-sm">₹{earnings}</span>
                </motion.div>
              )}

              {user ? (
                <div className="flex items-center gap-2">
                  <motion.div whileHover={{ scale: 1.05 }} className="flex items-center gap-2 bg-gradient-to-r from-blue-500 to-cyan-600 text-white px-4 py-2 rounded-xl shadow-lg">
                    <Bike className="w-4 h-4" />
                    <span className="text-sm">{user.name}</span>
                  </motion.div>
                  <motion.button whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={handleLogout} className="p-2.5 rounded-xl bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-900/50 transition-all">
                    <LogOut className="w-5 h-5" />
                  </motion.button>
                </div>
              ) : (
                <motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }} onClick={() => setShowAuth(true)} className="flex items-center gap-2 bg-gradient-to-r from-blue-500 to-cyan-600 text-white px-6 py-2.5 rounded-xl hover:from-blue-600 hover:to-cyan-700 transition-all shadow-lg shadow-blue-500/50">
                  <User className="w-4 h-4" />
                  <span>Login</span>
                </motion.button>
              )}
            </div>
          </div>
        </motion.header>

        {/* Body */}
        {user ? (
          <main className="max-w-7xl mx-auto px-4 py-8">
            {/* Stats */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-lg border border-blue-100 dark:border-gray-700">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-gray-600 dark:text-gray-400 text-sm">Today's Earnings</span>
                  <div className="w-10 h-10 bg-green-100 dark:bg-green-900/30 rounded-xl flex items-center justify-center">
                    <DollarSign className="w-5 h-5 text-green-600 dark:text-green-400" />
                  </div>
                </div>
                <div className="text-gray-900 dark:text-white text-2xl">₹{getTodayEarnings()}</div>
              </motion.div>

              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-lg border border-blue-100 dark:border-gray-700">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-gray-600 dark:text-gray-400 text-sm">Today's Deliveries</span>
                  <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/30 rounded-xl flex items-center justify-center">
                    <Package className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  </div>
                </div>
                <div className="text-gray-900 dark:text-white text-2xl">{getTodayDeliveries()}</div>
              </motion.div>

              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-lg border border-blue-100 dark:border-gray-700">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-gray-600 dark:text-gray-400 text-sm">Total Earnings</span>
                  <div className="w-10 h-10 bg-cyan-100 dark:bg-cyan-900/30 rounded-xl flex items-center justify-center">
                    <TrendingUp className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                  </div>
                </div>
                <div className="text-gray-900 dark:text-white text-2xl">₹{earnings}</div>
              </motion.div>
            </div>

            {/* Tabs */}
            <div className="flex items-center gap-4 mb-8">
              <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={() => setActiveTab("available")} className={`px-6 py-3 rounded-xl transition-all ${activeTab === "available" ? "bg-gradient-to-r from-blue-500 to-cyan-600 text-white shadow-lg shadow-blue-500/50" : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"}`}>
                Available {availableOrders.length > 0 && `(${availableOrders.length})`}
              </motion.button>
              <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={() => setActiveTab("active")} className={`px-6 py-3 rounded-xl transition-all ${activeTab === "active" ? "bg-gradient-to-r from-blue-500 to-cyan-600 text-white shadow-lg shadow-blue-500/50" : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"}`}>
                Active {activeDeliveries.length > 0 && `(${activeDeliveries.length})`}
              </motion.button>
              <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={() => setActiveTab("history")} className={`px-6 py-3 rounded-xl transition-all ${activeTab === "history" ? "bg-gradient-to-r from-blue-500 to-cyan-600 text-white shadow-lg shadow-blue-500/50" : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"}`}>
                History {completedDeliveries.length > 0 && `(${completedDeliveries.length})`}
              </motion.button>
            </div>

            {/* Available Orders */}
            {activeTab === "available" && (
              <div>
                {availableOrders.length === 0 ? (
                  <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="text-center py-20">
                    <div className="w-32 h-32 bg-gradient-to-br from-blue-200 to-cyan-200 dark:from-blue-900/30 dark:to-cyan-900/30 rounded-3xl mx-auto mb-6 flex items-center justify-center">
                      <Package className="w-16 h-16 text-blue-400 dark:text-blue-600" />
                    </div>
                    <h3 className="text-xl text-gray-900 dark:text-white mb-2">No Orders Available</h3>
                    <p className="text-gray-500 dark:text-gray-400">New delivery requests will appear here</p>
                  </motion.div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {availableOrders.map((order, idx) => (
                      <motion.div key={order.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: idx * 0.05 }} whileHover={{ y: -8, boxShadow: "0 20px 40px rgba(0,0,0,0.15)" }} className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-xl border-2 border-green-200 dark:border-green-900/50">
                        <div className="flex items-start justify-between mb-4">
                          <div>
                            <h3 className="text-gray-900 dark:text-white mb-1">{order.restaurantName}</h3>
                            <p className="text-sm text-gray-500 dark:text-gray-400">Order #{order.id.slice(-6)}</p>
                          </div>
                          <span className="px-3 py-1 rounded-full text-xs bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 animate-pulse">
                            Ready
                          </span>
                        </div>

                        <div className="space-y-3 mb-4">
                          <div className="flex items-start gap-2">
                            <MapPin className="w-5 h-5 text-blue-500 flex-shrink-0 mt-0.5" />
                            <p className="text-sm text-gray-600 dark:text-gray-400">{order.deliveryAddress}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Clock className="w-5 h-5 text-orange-500" />
                            <p className="text-sm text-gray-600 dark:text-gray-400">{new Date(order.createdAt).toLocaleTimeString()}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <User className="w-5 h-5 text-purple-500" />
                            <p className="text-sm text-gray-600 dark:text-gray-400">{order.customerName}</p>
                          </div>
                        </div>

                        <div className="border-t border-gray-200 dark:border-gray-700 pt-4 mb-4">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-sm text-gray-600 dark:text-gray-400">Order Total</span>
                            <span className="text-gray-900 dark:text-white">₹{order.total}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-gray-600 dark:text-gray-400">Delivery Fee</span>
                            <span className="text-green-600 dark:text-green-400">₹40</span>
                          </div>
                        </div>

                        <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={() => acceptOrder(order)} className="w-full bg-gradient-to-r from-green-500 to-emerald-600 text-white px-4 py-3 rounded-xl hover:from-green-600 hover:to-emerald-700 transition-all shadow-lg shadow-green-500/50 flex items-center justify-center gap-2">
                          <Check className="w-5 h-5" />
                          Accept Delivery
                        </motion.button>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Active Deliveries */}
            {activeTab === "active" && (
              <div>
                {activeDeliveries.length === 0 ? (
                  <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="text-center py-20">
                    <div className="w-32 h-32 bg-gradient-to-br from-orange-200 to-red-200 dark:from-orange-900/30 dark:to-red-900/30 rounded-3xl mx-auto mb-6 flex items-center justify-center">
                      <Navigation className="w-16 h-16 text-orange-400 dark:text-orange-600" />
                    </div>
                    <h3 className="text-xl text-gray-900 dark:text-white mb-2">No Active Deliveries</h3>
                    <p className="text-gray-500 dark:text-gray-400">Accept orders to start delivering</p>
                  </motion.div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {activeDeliveries.map((order, idx) => (
                      <motion.div key={order.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: idx * 0.05 }} className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-xl border-2 border-orange-200 dark:border-orange-900/50">
                        <div className="flex items-start justify-between mb-4">
                          <div>
                            <h3 className="text-gray-900 dark:text-white mb-1">{order.restaurantName}</h3>
                            <p className="text-sm text-gray-500 dark:text-gray-400">Order #{order.id.slice(-6)}</p>
                          </div>
                          <span className="px-3 py-1 rounded-full text-xs bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400">
                            In Progress
                          </span>
                        </div>

                        <div className="space-y-2 mb-4">
                          {order.items.map(item => (
                            <div key={item.id} className="flex items-center justify-between text-sm">
                              <span className="text-gray-600 dark:text-gray-400">{item.quantity}x {item.name}</span>
                              <span className="text-gray-900 dark:text-white">₹{item.price * item.quantity}</span>
                            </div>
                          ))}
                        </div>

                        <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl p-4 mb-4">
                          <div className="flex items-start gap-2 mb-2">
                            <MapPin className="w-5 h-5 text-blue-500 flex-shrink-0 mt-0.5" />
                            <div className="flex-1">
                              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Delivery Address</p>
                              <p className="text-sm text-gray-900 dark:text-white">{order.deliveryAddress}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <User className="w-5 h-5 text-purple-500" />
                            <div className="flex-1">
                              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Customer</p>
                              <p className="text-sm text-gray-900 dark:text-white">{order.customerName}</p>
                            </div>
                          </div>
                        </div>

                        <div className="border-t border-gray-200 dark:border-gray-700 pt-4 mb-4">
                          <div className="flex items-center justify-between">
                            <span className="text-gray-600 dark:text-gray-400">Your Earnings</span>
                            <span className="text-green-600 dark:text-green-400">₹40</span>
                          </div>
                        </div>

                        <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={() => completeDelivery(order.id)} className="w-full bg-gradient-to-r from-blue-500 to-cyan-600 text-white px-4 py-3 rounded-xl hover:from-blue-600 hover:to-cyan-700 transition-all shadow-lg shadow-blue-500/50 flex items-center justify-center gap-2">
                          <Check className="w-5 h-5" />
                          Complete Delivery
                        </motion.button>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* History */}
            {activeTab === "history" && (
              <div>
                {completedDeliveries.length === 0 ? (
                  <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="text-center py-20">
                    <div className="w-32 h-32 bg-gradient-to-br from-gray-200 to-gray-300 dark:from-gray-700 dark:to-gray-600 rounded-3xl mx-auto mb-6 flex items-center justify-center">
                      <Package className="w-16 h-16 text-gray-400 dark:text-gray-500" />
                    </div>
                    <h3 className="text-xl text-gray-900 dark:text-white mb-2">No Delivery History</h3>
                    <p className="text-gray-500 dark:text-gray-400">Completed deliveries will appear here</p>
                  </motion.div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {completedDeliveries.map((order, idx) => (
                      <motion.div key={order.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: idx * 0.03 }} className="bg-white dark:bg-gray-800 rounded-2xl p-4 shadow-lg border border-gray-100 dark:border-gray-700">
                        <div className="flex items-start justify-between mb-3">
                          <div>
                            <h4 className="text-gray-900 dark:text-white text-sm mb-1">{order.restaurantName}</h4>
                            <p className="text-xs text-gray-500 dark:text-gray-400">Order #{order.id.slice(-6)}</p>
                            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">{new Date(order.createdAt).toLocaleDateString()}</p>
                          </div>
                          <div className="flex items-center gap-1">
                            <Check className="w-4 h-4 text-green-500" />
                            <span className="text-green-600 dark:text-green-400 text-sm">₹40</span>
                          </div>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-1">📍 {order.deliveryAddress}</p>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </main>
        ) : (
          <div className="max-w-md mx-auto px-4 py-20 text-center">
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="bg-white dark:bg-gray-800 rounded-3xl p-8 shadow-2xl">
              <div className="w-20 h-20 bg-gradient-to-br from-blue-500 to-cyan-600 rounded-3xl mx-auto mb-6 flex items-center justify-center">
                <Bike className="w-10 h-10 text-white" />
              </div>
              <h2 className="text-gray-900 dark:text-white mb-3">Welcome to FoodHub</h2>
              <p className="text-gray-600 dark:text-gray-400 mb-6">Join as a delivery partner and start earning</p>
              <motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }} onClick={() => setShowAuth(true)} className="w-full bg-gradient-to-r from-blue-500 to-cyan-600 text-white px-6 py-3 rounded-xl hover:from-blue-600 hover:to-cyan-700 transition-all shadow-lg shadow-blue-500/50">
                Get Started
              </motion.button>
            </motion.div>
          </div>
        )}

        {/* Auth modal */}
        <AnimatePresence>
          {showAuth && (
            <>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowAuth(false)} className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="bg-white dark:bg-gray-800 rounded-3xl p-8 max-w-md w-full shadow-2xl">
                  <h2 className="text-gray-900 dark:text-white mb-6">{authMode === "login" ? "Login" : "Join as Delivery Partner"}</h2>

                  <form onSubmit={handleAuth} className="space-y-4">
                    {authMode === "signup" && (
                      <div>
                        <label className="block text-sm text-gray-600 dark:text-gray-400 mb-2">Full Name</label>
                        <input type="text" value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} required className="w-full px-4 py-3 rounded-xl border-2 border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:border-blue-500 dark:focus:border-blue-500 focus:outline-none transition-all" />
                      </div>
                    )}

                    <div>
                      <label className="block text-sm text-gray-600 dark:text-gray-400 mb-2">Email</label>
                      <input type="email" value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} required className="w-full px-4 py-3 rounded-xl border-2 border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:border-blue-500 dark:focus:border-blue-500 focus:outline-none transition-all" />
                    </div>

                    {authMode === "signup" && (
                      <>
                        <div>
                          <label className="block text-sm text-gray-600 dark:text-gray-400 mb-2">Phone</label>
                          <input type="tel" value={authForm.phone} onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })} required className="w-full px-4 py-3 rounded-xl border-2 border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:border-blue-500 dark:focus:border-blue-500 focus:outline-none transition-all" />
                        </div>
                        <div>
                          <label className="block text-sm text-gray-600 dark:text-gray-400 mb-2">Vehicle Number</label>
                          <input type="text" value={authForm.vehicleNumber} onChange={(e) => setAuthForm({ ...authForm, vehicleNumber: e.target.value })} required placeholder="e.g., MH01AB1234" className="w-full px-4 py-3 rounded-xl border-2 border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:border-blue-500 dark:focus:border-blue-500 focus:outline-none transition-all" />
                        </div>
                      </>
                    )}

                    <div>
                      <label className="block text-sm text-gray-600 dark:text-gray-400 mb-2">Password</label>
                      <input type="password" value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} required className="w-full px-4 py-3 rounded-xl border-2 border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:border-blue-500 dark:focus:border-blue-500 focus:outline-none transition-all" />
                    </div>

                    <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} type="submit" className="w-full bg-gradient-to-r from-blue-500 to-cyan-600 text-white py-3 rounded-xl hover:from-blue-600 hover:to-cyan-700 transition-all shadow-lg shadow-blue-500/50">
                      {authMode === "login" ? "Login" : "Register"}
                    </motion.button>
                  </form>

                  <div className="mt-4 text-center">
                    <button onClick={() => setAuthMode(authMode === "login" ? "signup" : "login")} className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 text-sm transition-all">
                      {authMode === "login" ? "Don't have an account? Register" : "Already have an account? Login"}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
