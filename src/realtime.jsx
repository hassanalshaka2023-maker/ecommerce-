import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { io } from "socket.io-client";
import { socketUrl } from "./api";
import { useStore } from "./context";
import { getToken } from "./storage";

const RealtimeContext = createContext(null);

export function RealtimeProvider({ children }) {
  const { user } = useStore();
  const socketRef = useRef(null);
  const [status, setStatus] = useState("offline");
  const [revision, setRevision] = useState(0);
  const listeners = useRef(new Set());
  useEffect(() => {
    if (!user) {
      setStatus("offline");
      return;
    }
    const socket = io(socketUrl, {
      auth: { token: getToken() },
      transports: ["websocket"],
      autoConnect: false,
    });
    socketRef.current = socket;
    setStatus("connecting");
    socket.on("connect", async () => {
      setStatus("connected");
      if (user.role === "admin") {
        try {
          const result = await socket
            .timeout(5000)
            .emitWithAck("subscribe", { channel: "admin" });
          if (!result?.ok) setStatus("offline");
        } catch {
          setStatus("offline");
        }
      }
      setRevision((value) => value + 1);
    });
    socket.on("disconnect", () => setStatus("offline"));
    socket.on("connect_error", () => setStatus("offline"));
    for (const event of ["order.created", "order.status_changed"]) {
      socket.on(event, (payload) => {
        listeners.current.forEach((listener) => listener(event, payload));
      });
    }
    socket.connect();
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user?.id, user?.role]);

  const listen = useCallback((listener) => {
    listeners.current.add(listener);
    return () => listeners.current.delete(listener);
  }, []);
  const subscribe = useCallback(async (orderId) => {
    const socket = socketRef.current;
    if (!socket?.connected) return false;
    try {
      const result = await socket
        .timeout(5000)
        .emitWithAck("subscribe", { channel: "order", orderId });
      return Boolean(result?.ok);
    } catch {
      return false;
    }
  }, []);
  const unsubscribe = useCallback((orderId) => {
    if (socketRef.current?.connected)
      socketRef.current.emit("unsubscribe", { channel: "order", orderId });
  }, []);
  return (
    <RealtimeContext.Provider
      value={{ status, revision, listen, subscribe, unsubscribe }}
    >
      {children}
    </RealtimeContext.Provider>
  );
}

export const useRealtime = () => useContext(RealtimeContext);

// Follow only orders returned by the authorized API; resubscribe after reconnect.
export function useOrderUpdates(orderIds, refresh) {
  const { status, revision, listen, subscribe, unsubscribe } = useRealtime();
  const idsKey = orderIds.join(",");
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (status === "connected") orderIds.forEach((id) => subscribe(id));
    return () => orderIds.forEach((id) => unsubscribe(id));
  }, [idsKey, revision, status, subscribe, unsubscribe]);
  useEffect(() => listen(() => refreshRef.current()), [listen]);
  useEffect(() => {
    // Reconcile changes missed while the tab was disconnected or hidden.
    const refreshVisible = () => {
      if (document.visibilityState === "visible") refreshRef.current();
    };
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    const timer = setInterval(
      refreshVisible,
      status === "connected" ? 60000 : 15000,
    );
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [status]);
  useEffect(() => {
    if (revision > 0) refreshRef.current();
  }, [revision]);
}
