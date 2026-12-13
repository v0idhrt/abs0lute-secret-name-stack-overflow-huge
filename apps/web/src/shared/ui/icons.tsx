import Add01Icon from '@hugeicons/core-free-icons/Add01Icon';
import ArrowDown01Icon from '@hugeicons/core-free-icons/ArrowDown01Icon';
import ArrowDownRight01Icon from '@hugeicons/core-free-icons/ArrowDownRight01Icon';
import ArrowLeft02Icon from '@hugeicons/core-free-icons/ArrowLeft02Icon';
import ArrowLeftRightIcon from '@hugeicons/core-free-icons/ArrowLeftRightIcon';
import ArrowRight02Icon from '@hugeicons/core-free-icons/ArrowRight02Icon';
import ArrowUp02Icon from '@hugeicons/core-free-icons/ArrowUp02Icon';
import ArrowUpRight01Icon from '@hugeicons/core-free-icons/ArrowUpRight01Icon';
import Attachment01Icon from '@hugeicons/core-free-icons/Attachment01Icon';
import Bookmark02Icon from '@hugeicons/core-free-icons/Bookmark02Icon';
import Briefcase01Icon from '@hugeicons/core-free-icons/Briefcase01Icon';
import BubbleChatIcon from '@hugeicons/core-free-icons/BubbleChatIcon';
import Building03Icon from '@hugeicons/core-free-icons/Building03Icon';
import BulbIcon from '@hugeicons/core-free-icons/BulbIcon';
import Cancel01Icon from '@hugeicons/core-free-icons/Cancel01Icon';
import ChartIncreaseIcon from '@hugeicons/core-free-icons/ChartIncreaseIcon';
import CheckmarkBadge01Icon from '@hugeicons/core-free-icons/CheckmarkBadge01Icon';
import Copy01Icon from '@hugeicons/core-free-icons/Copy01Icon';
import File02Icon from '@hugeicons/core-free-icons/File02Icon';
import FilterHorizontalIcon from '@hugeicons/core-free-icons/FilterHorizontalIcon';
import FolderOpenIcon from '@hugeicons/core-free-icons/FolderOpenIcon';
import HelpCircleIcon from '@hugeicons/core-free-icons/HelpCircleIcon';
import Image02Icon from '@hugeicons/core-free-icons/Image02Icon';
import InformationCircleIcon from '@hugeicons/core-free-icons/InformationCircleIcon';
import Loading03Icon from '@hugeicons/core-free-icons/Loading03Icon';
import LockKeyIcon from '@hugeicons/core-free-icons/LockKeyIcon';
import Menu01Icon from '@hugeicons/core-free-icons/Menu01Icon';
import Moon02Icon from '@hugeicons/core-free-icons/Moon02Icon';
import Notification03Icon from '@hugeicons/core-free-icons/Notification03Icon';
import PencilEdit02Icon from '@hugeicons/core-free-icons/PencilEdit02Icon';
import RadioTowerIcon from '@hugeicons/core-free-icons/RadioTowerIcon';
import Search01Icon from '@hugeicons/core-free-icons/Search01Icon';
import SearchVisualIcon from '@hugeicons/core-free-icons/SearchVisualIcon';
import Settings01Icon from '@hugeicons/core-free-icons/Settings01Icon';
import Sun03Icon from '@hugeicons/core-free-icons/Sun03Icon';
import Tick02Icon from '@hugeicons/core-free-icons/Tick02Icon';
import UserCircleIcon from '@hugeicons/core-free-icons/UserCircleIcon';
import UserGroupIcon from '@hugeicons/core-free-icons/UserGroupIcon';
import { HugeiconsIcon, type HugeiconsIconProps, type IconSvgElement } from '@hugeicons/react';

type Props = Omit<HugeiconsIconProps, 'icon' | 'altIcon' | 'showAlt'>;
function glyph(icon: IconSvgElement) {
  // biome-ignore lint/correctness/noComponentHookFactories: glyphs become plain components without hooks
  return function InterfaceIcon(props: Props) {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        focusable="false"
        size={24}
        strokeWidth={1.75}
        {...props}
        icon={icon}
      />
    );
  };
}

export type InterfaceIcon = ReturnType<typeof glyph>;

export const ArrowDownRight = glyph(ArrowDownRight01Icon);
export const ArrowLeft = glyph(ArrowLeft02Icon);
export const ArrowLeftRight = glyph(ArrowLeftRightIcon);
export const ArrowRight = glyph(ArrowRight02Icon);
export const ArrowUp = glyph(ArrowUp02Icon);
export const ArrowUpRight = glyph(ArrowUpRight01Icon);
export const BadgeCheck = glyph(CheckmarkBadge01Icon);
export const Bell = glyph(Notification03Icon);
export const Bookmark = glyph(Bookmark02Icon);
export const Briefcase = glyph(Briefcase01Icon);
export const Building2 = glyph(Building03Icon);
export const Check = glyph(Tick02Icon);
export const ChevronDown = glyph(ArrowDown01Icon);
export const CircleHelp = glyph(HelpCircleIcon);
export const CircleUserRound = glyph(UserCircleIcon);
export const Copy = glyph(Copy01Icon);
export const FileText = glyph(File02Icon);
export const FolderOpen = glyph(FolderOpenIcon);
export const Images = glyph(Image02Icon);
export const Info = glyph(InformationCircleIcon);
export const Lightbulb = glyph(BulbIcon);
export const LoaderCircle = glyph(Loading03Icon);
export const LockKeyhole = glyph(LockKeyIcon);
export const MessageCircle = glyph(BubbleChatIcon);
export const Moon = glyph(Moon02Icon);
export const Paperclip = glyph(Attachment01Icon);
export const Pencil = glyph(PencilEdit02Icon);
export const Plus = glyph(Add01Icon);
export const Radio = glyph(RadioTowerIcon);
export const ScanSearch = glyph(SearchVisualIcon);
export const Search = glyph(Search01Icon);
export const Settings = glyph(Settings01Icon);
export const SlidersHorizontal = glyph(FilterHorizontalIcon);
export const Sun = glyph(Sun03Icon);
export const TrendingUp = glyph(ChartIncreaseIcon);
export const Users = glyph(UserGroupIcon);
export const Menu = glyph(Menu01Icon);
export const X = glyph(Cancel01Icon);
