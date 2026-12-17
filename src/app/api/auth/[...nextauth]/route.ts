import NextAuth, { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { findByCredential } from '../../../../repository/user.repository';
import { verifyAndMigratePassword } from '../../../../service/auth.service';
import { getClientIp } from '../../../../lib/ip/ipMatch';
import {
  checkIpAccess,
  logBlocked,
  IP_BLOCKED_CODE,
} from '../../../../service/ipRestriction.service';

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        username: { label: 'Username or Email', type: 'text' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, req) {
        if (!credentials?.username || !credentials?.password) {
          return null;
        }

        const user = await findByCredential(credentials.username);
        if (!user || !user.password) {
          return null;
        }

        const isValid = await verifyAndMigratePassword(
          credentials.password,
          user.password,
          user.uid
        );

        if (!isValid) {
          return null;
        }

        const permissionNames = (user as { role?: { permissions?: { permission?: { permissionName?: string } }[] } }).role?.permissions
          ?.map((rp: { permission?: { permissionName?: string } }) => rp.permission?.permissionName)
          .filter(Boolean)
          .join(',') || '';

        // IP restriction: checked only after the password is right, so the
        // message never tells an outsider whether a username exists.
        const ip = getClientIp(req?.headers as Record<string, string | string[] | undefined>);
        const decision = await checkIpAccess({
          uid: user.uid,
          ip,
          knownPermissions: permissionNames ? permissionNames.split(',') : [],
        });
        if (!decision.allowed) {
          await logBlocked({
            userId: user.uid,
            username: user.nickname ?? user.username ?? null,
            ip,
            stage: 'login',
            path: '/login',
          });
          // next-auth passes this message to the login form as `error`.
          throw new Error(`${IP_BLOCKED_CODE}|${ip ?? 'unknown'}`);
        }

        return {
          id: String(user.uid),
          name: user.name,
          email: user.email,
          nickname: user.nickname,
          userPermissions: permissionNames,
          teamId: user.teamId,
          roleId: user.roleId,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      const nowSeconds = Math.floor(Date.now() / 1000);
      const MAX_AGE_SECONDS = 24 * 60 * 60; // 24 hours

      if (user) {
        // Fresh login — record the exact login timestamp in the token.
        token.uid = user.id;
        token.nickname = user.nickname;
        token.userPermissions = user.userPermissions;
        token.teamId = user.teamId;
        token.roleId = user.roleId;
        token.loginTime = nowSeconds;
      }

      // Hard expiry: if 24 hours have elapsed since the original login, invalidate the token.
      // This forces re-login even if the user has been continuously active, because
      // NextAuth's rolling session would otherwise reset the cookie expiry on every request.
      if (token.loginTime && nowSeconds - (token.loginTime as number) > MAX_AGE_SECONDS) {
        // Returning an empty object signals NextAuth to treat the session as expired.
        return {} as typeof token;
      }

      return token;
    },
    async session({ session, token }) {
      if (!token || !token.uid) {
        delete (session as any).user;
        return session;
      }
      if (session.user) {
        session.user.id = token.uid;
        session.user.nickname = token.nickname;
        session.user.userPermissions = token.userPermissions;
        session.user.teamId = token.teamId;
        session.user.roleId = token.roleId;
      }
      return session;
    },
  },
  pages: {
    signIn: '/login',
  },
  session: {
    strategy: 'jwt',
    maxAge: 24 * 60 * 60, // 24 hours
  },
  secret: process.env.NEXTAUTH_SECRET,
};

const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };
