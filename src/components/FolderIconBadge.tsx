import React from 'react';
import {
  Baby,
  Briefcase,
  Building2,
  Bus,
  Car,
  Coins,
  Folder,
  Fuel,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Mail,
  Plane,
  Receipt,
  Scale,
  Shield,
  ShieldCheck,
  Store,
  Users,
  Wifi,
  Zap,
} from 'lucide-react';
import { FolderColorKey, FolderIconKey } from '../types/vault';
import { FOLDER_COLOR_STYLES } from '../lib/formatters';

interface FolderIconBadgeProps {
  icon: FolderIconKey;
  color: FolderColorKey;
  size?: 'sm' | 'md' | 'lg';
}

export const FolderIconBadge: React.FC<FolderIconBadgeProps> = ({
  icon,
  color,
  size = 'md',
}) => {
  const palette = FOLDER_COLOR_STYLES[color] ?? FOLDER_COLOR_STYLES.teal;

  const boxSize =
    size === 'sm'
      ? 'h-9 w-9 rounded-xl'
      : size === 'lg'
        ? 'h-12 w-12 rounded-2xl'
        : 'h-11 w-11 rounded-xl';

  const iconSize = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-6 w-6' : 'h-5 w-5';

  const renderIcon = () => {
    switch (icon) {
      case 'health':
        return <HeartPulse className={iconSize} strokeWidth={1.9} />;
      case 'caf':
        return <Baby className={iconSize} strokeWidth={1.9} />;
      case 'mutuelle':
        return <ShieldCheck className={iconSize} strokeWidth={1.9} />;
      case 'police':
        return <Shield className={iconSize} strokeWidth={1.9} />;
      case 'bank':
        return <Landmark className={iconSize} strokeWidth={1.9} />;
      case 'car':
        return <Car className={iconSize} strokeWidth={1.9} />;
      case 'travel':
        return <Plane className={iconSize} strokeWidth={1.9} />;
      case 'electricity':
        return <Zap className={iconSize} strokeWidth={1.9} />;
      case 'internet':
        return <Wifi className={iconSize} strokeWidth={1.9} />;
      case 'home':
        return <Home className={iconSize} strokeWidth={1.9} />;
      case 'work':
        return <Briefcase className={iconSize} strokeWidth={1.9} />;
      case 'taxes':
        return <Receipt className={iconSize} strokeWidth={1.9} />;
      case 'store':
        return <Store className={iconSize} strokeWidth={1.9} />;
      case 'users':
        return <Users className={iconSize} strokeWidth={1.9} />;
      case 'transport':
        return <Bus className={iconSize} strokeWidth={1.9} />;
      case 'fuel':
        return <Fuel className={iconSize} strokeWidth={1.9} />;
      case 'school':
        return <GraduationCap className={iconSize} strokeWidth={1.9} />;
      case 'justice':
        return <Scale className={iconSize} strokeWidth={1.9} />;
      case 'mail':
        return <Mail className={iconSize} strokeWidth={1.9} />;
      case 'city':
        return <Building2 className={iconSize} strokeWidth={1.9} />;
      case 'retirement':
        return <Coins className={iconSize} strokeWidth={1.9} />;
      default:
        return <Folder className={iconSize} strokeWidth={1.9} />;
    }
  };

  return (
    <div
      className={`flex shrink-0 items-center justify-center ${boxSize} ${palette.iconBg} ${palette.iconText}`}
    >
      {renderIcon()}
    </div>
  );
};
