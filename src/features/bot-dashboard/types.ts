export type AccessLevel = 'support' | 'owner' | 'delegate';

export type MemberPage = 'pix' | 'my-vip';

export type DashboardGuild = {
  id: string;
  name: string;
  icon?: string;
  botPresent: boolean;
  lastSeenAt?: string;
  /** `member`: só as páginas em `pages`. */
  accessLevel: AccessLevel | 'member';
  pages?: MemberPage[];
};

export type RoleOption = { id: string; name: string; color?: number | null };
