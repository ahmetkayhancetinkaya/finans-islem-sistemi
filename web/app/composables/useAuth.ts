import type { Me, Role } from '~/types';

export interface LoginInput {
  email: string;
  password: string;
  role: Role;
}

export interface RegisterCustomerInput {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  password: string;
}

export interface RegisterEmployeeInput {
  email: string;
  password: string;
  inviteCode: string;
}

/** Oturumdaki kullanıcı ve giriş/kayıt/çıkış işlemleri. */
export function useAuth() {
  const user = useState<Me | null>('auth:user', () => null);
  const loaded = useState('auth:loaded', () => false);
  const api = useApi('composables/useAuth.ts');

  /** Sayfa ilk açıldığında: tarayıcıda geçerli bir oturum çerezi var mı? */
  async function fetchMe(): Promise<void> {
    try {
      user.value = await api<Me>('/auth/me');
    } catch {
      user.value = null;
    } finally {
      loaded.value = true;
    }
  }

  async function login(input: LoginInput): Promise<Me> {
    user.value = await api<Me>('/auth/login', { method: 'POST', body: input });
    return user.value;
  }

  async function registerCustomer(input: RegisterCustomerInput): Promise<Me> {
    user.value = await api<Me>('/auth/register', { method: 'POST', body: input });
    return user.value;
  }

  async function registerEmployee(input: RegisterEmployeeInput): Promise<Me> {
    user.value = await api<Me>('/auth/register/employee', { method: 'POST', body: input });
    return user.value;
  }

  async function logout(): Promise<void> {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    user.value = null;
    await navigateTo('/login');
  }

  /** Rolüne göre kullanıcının ana sayfası */
  const homePath = computed(() => (user.value?.role === 'EMPLOYEE' ? '/staff' : '/customer'));

  return { user, loaded, fetchMe, login, registerCustomer, registerEmployee, logout, homePath };
}
