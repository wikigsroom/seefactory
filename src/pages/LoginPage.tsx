import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Factory, Loader2 } from "lucide-react";
import { apiRequest } from "../lib/api";
import { useAuthStore } from "../lib/authStore";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Card, CardContent } from "../components/ui/card";

export function LoginPage() {
  const navigate = useNavigate();
  const { accessToken, setAuth } = useAuthStore();
  const [account, setAccount] = useState("admin@seefactory.ai");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (accessToken) {
    return <Navigate to="/dashboard" replace />;
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const result = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        user?: { id: string; account: string; nickname: string; role: string };
        admin?: { id: string; account: string; nickname: string; role: string };
      }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ account, password })
      });
      const admin = result.admin || result.user;
      if (!admin) throw new Error("登录响应缺少管理员信息");
      setAuth({ accessToken: result.accessToken, refreshToken: result.refreshToken, admin });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="grid min-h-screen place-items-center p-4 factory-grid">
      <Card className="w-full max-w-md overflow-hidden">
        <div className="border-b border-admin-line p-5">
          <div className="mb-6 inline-grid h-12 w-12 place-items-center rounded-md border border-admin-cyan/30 bg-admin-cyan/10 text-admin-cyan">
            <Factory />
          </div>
          <h1 className="text-2xl font-semibold">seeFactory 管理后台</h1>
          <p className="mt-2 text-sm text-admin-muted">使用超级管理员账号登录。</p>
        </div>
        <CardContent>
          <form className="space-y-4" onSubmit={submit}>
            <label className="block space-y-2">
              <span className="text-sm text-admin-muted">账号</span>
              <Input value={account} placeholder="请输入管理员账号，例如 admin@seefactory.ai" onChange={(event) => setAccount(event.target.value)} autoComplete="username" />
            </label>
            <label className="block space-y-2">
              <span className="text-sm text-admin-muted">密码</span>
              <Input type="password" value={password} placeholder="请输入管理员密码" onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
            </label>
            {error && <div className="rounded-md border border-admin-rose/30 bg-admin-rose/10 p-3 text-sm text-admin-rose">{error}</div>}
            <Button className="w-full" type="submit" disabled={loading}>
              {loading && <Loader2 className="animate-spin" size={16} />}
              登录
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
