// A person's avatar: the GitHub picture when the URL is GitHub's avatar host, initials otherwise,
// a generic glyph when the name has neither. Decorative: the text beside it names the person.
import { UserRound } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { githubAvatar, initials } from '@/domain/avatar.ts';

export function MemberAvatar(props: {
  name: string;
  avatarUrl: string | null | undefined;
  size?: 'default' | 'sm';
  className?: string;
}) {
  const avatar = githubAvatar(props.avatarUrl);
  const letters = initials(props.name);
  return (
    <Avatar aria-hidden="true" size={props.size ?? 'default'} className={props.className}>
      {avatar && <AvatarImage src={avatar} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback className={props.size === 'sm' ? 'text-[10px]' : undefined}>
        {letters ?? <UserRound className="size-4" />}
      </AvatarFallback>
    </Avatar>
  );
}
