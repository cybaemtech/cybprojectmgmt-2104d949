import { useState, useMemo } from "react";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { 
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, AreaChart, Area,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer 
} from "recharts";
import { 
  AlertCircle, TrendingUp, Target, 
  Clock, BarChart3, PieChart as PieChartIcon, Activity, AlertTriangle,
  Sparkles, Star, Users, CheckCircle2, Timer, Copy, Check, Search, 
  ArrowUpDown, Flame, ShieldAlert, Lightbulb, FileText, Bot, ArrowRight,
  TrendingDown, CheckCircle, Calendar, Download, Printer, CalendarDays,
  FileSpreadsheet, Filter, RefreshCw, X
} from "lucide-react";
import { Project, WorkItem, User } from "@/types/schema";
import { 
  format, parseISO, isValid, startOfWeek, endOfWeek, addWeeks, 
  isBefore, subDays, subMonths 
} from "date-fns";
import { cn } from "@/lib/utils";
import { projectStore, workItemStore, getLocalUser, userStore } from "@/lib/local-store";
import { useToast } from "@/hooks/use-toast";

const priorityColors = {
  LOW: '#10b981',
  MEDIUM: '#f59e0b', 
  HIGH: '#f97316',
  CRITICAL: '#ef4444',
};

// Safe parser for hours (e.g. "4.5", "8h", 8, null)
const parseHours = (val: any): number => {
  if (val == null) return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  const parsed = parseFloat(cleaned);
  return isNaN(parsed) ? 0 : parsed;
};

// Standard month definitions (Month 1 to Month 12)
const MONTHS_LIST = [
  { num: 1, name: "January", short: "Jan", label: "Month 1 (Jan)" },
  { num: 2, name: "February", short: "Feb", label: "Month 2 (Feb)" },
  { num: 3, name: "March", short: "Mar", label: "Month 3 (Mar)" },
  { num: 4, name: "April", short: "Apr", label: "Month 4 (Apr)" },
  { num: 5, name: "May", short: "May", label: "Month 5 (May)" },
  { num: 6, name: "June", short: "Jun", label: "Month 6 (Jun)" },
  { num: 7, name: "July", short: "Jul", label: "Month 7 (Jul)" },
  { num: 8, name: "August", short: "Aug", label: "Month 8 (Aug)" },
  { num: 9, name: "September", short: "Sep", label: "Month 9 (Sep)" },
  { num: 10, name: "October", short: "Oct", label: "Month 10 (Oct)" },
  { num: 11, name: "November", short: "Nov", label: "Month 11 (Nov)" },
  { num: 12, name: "December", short: "Dec", label: "Month 12 (Dec)" },
];

export type TimeframeType = 
  | 'weekly' 
  | 'monthly' 
  | '3months' 
  | 'quarterly' 
  | '6months' 
  | 'annual' 
  | 'custom' 
  | 'all';

export default function Reports() {
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [reportScope, setReportScope] = useState<'project' | 'workspace'>('workspace');
  const [activeTab, setActiveTab] = useState<string>('overview');
  
  // Employee Sub-View: 'summary' (all employees comparison) or 'monthly' (individual month-wise 1,2,3,4 report)
  const [employeeSubView, setEmployeeSubView] = useState<'summary' | 'monthly'>('monthly');

  // Active Employee Dropdown Selection (defaults to first active employee or 'all')
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');

  // ─── TIMEFRAME PRESETS & CUSTOM DATE FILTERS ──────────────────────────
  const [timeframeType, setTimeframeType] = useState<TimeframeType>('monthly');

  // Weekly sub-filter: 'this_week' | 'last_week' | 'last_7_days'
  const [weeklyFilter, setWeeklyFilter] = useState<'this_week' | 'last_week' | 'last_7_days'>('this_week');

  // Monthly sub-filter: 0 for "All Months", or 1..12
  const [selectedMonthNum, setSelectedMonthNum] = useState<number>(0);

  // Quarterly sub-filter: 'all' | 'Q1' | 'Q2' | 'Q3' | 'Q4'
  const [quarterFilter, setQuarterFilter] = useState<'all' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('all');

  // 6-Months sub-filter: 'last_6_months' | 'H1' | 'H2'
  const [sixMonthsFilter, setSixMonthsFilter] = useState<'last_6_months' | 'H1' | 'H2'>('last_6_months');

  // Annual sub-filter: Year selection
  const [annualYearFilter, setAnnualYearFilter] = useState<string>('2026');

  // Custom Date Range: Start and End Dates
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');

  // Status Filter within Report Table
  const [monthlyStatusFilter, setMonthlyStatusFilter] = useState<string>('ALL');

  // Employee filter and search state (for Team Comparison mode)
  const [employeeSearch, setEmployeeSearch] = useState<string>('');
  const [activeOnly, setActiveOnly] = useState<boolean>(true);
  const [sortField, setSortField] = useState<'name' | 'totalTasks' | 'completed' | 'inProgress' | 'actualHours' | 'estHours' | 'progress'>('totalTasks');
  const [sortAsc, setSortAsc] = useState<boolean>(false);

  // AI Modal state
  const [isAiModalOpen, setIsAiModalOpen] = useState<boolean>(false);
  const [copiedAiReport, setCopiedAiReport] = useState<boolean>(false);

  const { toast } = useToast();
  const currentUser = getLocalUser();
  const projects = projectStore.all();
  const allUsers = userStore.all();

  const allWorkItems = workItemStore.all().map(item => {
    const project = projects.find(p => p.id === item.projectId);
    return { ...item, projectKey: project?.key || '', projectName: project?.name || '' };
  });

  const isAdminOrScrum = currentUser && (currentUser.role === 'ADMIN' || currentUser.role === 'SCRUM_MASTER');
  const filteredProjects = projects;

  // Filter work items for user and scope
  const filteredWorkItems = useMemo(() => {
    let items = allWorkItems;
    if (!isAdminOrScrum && currentUser) {
      items = items.filter((item: any) => item.assigneeId === currentUser.id);
    }
    if (reportScope === 'workspace') {
      return items;
    } else if (selectedProject) {
      return items.filter((item: any) => item.projectId === parseInt(selectedProject));
    }
    return [];
  }, [allWorkItems, reportScope, selectedProject, currentUser, isAdminOrScrum]);

  // General Analytics calculations
  const analytics = useMemo(() => {
    const items = filteredWorkItems;
    const now = new Date();
    
    const totalItems = items.length;
    const completedItems = items.filter(item => item.status === 'DONE').length;
    const inProgressItems = items.filter(item => item.status === 'IN_PROGRESS').length;
    const todoItems = items.filter(item => item.status === 'TODO').length;
    const completionRate = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;
    
    const overdueItems = items.filter(item => {
      if (item.status === 'DONE') return false;
      if (!item.endDate) return false;
      const endDate = typeof item.endDate === 'string' ? parseISO(item.endDate) : item.endDate;
      return isValid(endDate) && isBefore(endDate, now);
    }).length;
    
    const typeDistribution = ['EPIC', 'FEATURE', 'STORY', 'TASK', 'BUG'].map(type => {
      const count = items.filter(item => item.type === type).length;
      const completed = items.filter(item => item.type === type && item.status === 'DONE').length;
      return {
        name: type,
        total: count,
        completed: completed,
        completionRate: count > 0 ? Math.round((completed / count) * 100) : 0,
      };
    });
    
    const priorityDistribution = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map(priority => ({
      name: priority,
      value: items.filter(item => item.priority === priority).length,
      color: priorityColors[priority as keyof typeof priorityColors],
    }));
    
    const statusDistribution = [
      { name: 'TODO', value: todoItems, color: '#f59e0b' },
      { name: 'IN_PROGRESS', value: inProgressItems, color: '#3b82f6' },
      { name: 'DONE', value: completedItems, color: '#10b981' }
    ];
    
    const weeklyTrend = [];
    for (let i = 7; i >= 0; i--) {
      const weekStart = addWeeks(startOfWeek(now), -i);
      const weekEnd = endOfWeek(weekStart);
      
      const completed = items.filter(item => {
        if (item.status !== 'DONE') return false;
        const dateField = item.completedAt || item.updatedAt;
        if (!dateField) return false;
        
        const completedDate = typeof dateField === 'string' ? parseISO(dateField) : dateField;
        return isValid(completedDate) && 
               completedDate >= weekStart && 
               completedDate <= weekEnd;
      }).length;
      
      const created = items.filter(item => {
        const createdDate = typeof item.createdAt === 'string' ? parseISO(item.createdAt) : item.createdAt;
        return isValid(createdDate) && 
               createdDate >= weekStart && 
               createdDate <= weekEnd;
      }).length;
      
      weeklyTrend.push({
        week: format(weekStart, 'MMM d'),
        completed,
        created,
        net: completed - created
      });
    }
    
    const projectPerformance = reportScope === 'workspace' ? projects.map(project => {
      const projectItems = items.filter((item: any) => item.projectId === project.id);
      const total = projectItems.length;
      const completed = projectItems.filter(item => item.status === 'DONE').length;
      const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
      
      return {
        name: project.key,
        fullName: project.name,
        completion: rate,
        total: total,
        completed: completed,
        overdue: projectItems.filter(item => {
          if (item.status === 'DONE') return false;
          if (!item.endDate) return false;
          const endDate = typeof item.endDate === 'string' ? parseISO(item.endDate) : item.endDate;
          return isValid(endDate) && isBefore(endDate, now);
        }).length
      };
    }).filter(p => p.total > 0) : [];
    
    const velocity = [];
    for (let i = 3; i >= 0; i--) {
      const weekStart = addWeeks(startOfWeek(now), -i);
      const weekEnd = endOfWeek(weekStart);
      
      const completed = items.filter(item => {
        if (item.status !== 'DONE') return false;
        const dateField = item.completedAt || item.updatedAt;
        if (!dateField) return false;
        
        const completedDate = typeof dateField === 'string' ? parseISO(dateField) : dateField;
        return isValid(completedDate) && 
               completedDate >= weekStart && 
               completedDate <= weekEnd;
      }).length;
      
      velocity.push({
        week: format(weekStart, 'MMM d'),
        velocity: completed
      });
    }
    
    let avgVelocity = velocity.length > 0 ? 
      Math.round(velocity.reduce((sum, v) => sum + v.velocity, 0) / velocity.length) : 0;
    
    if (avgVelocity === 0 && completedItems > 0) {
      avgVelocity = Math.round(completedItems / 4);
    }
    
    return {
      totalItems,
      completedItems,
      inProgressItems,
      todoItems,
      completionRate,
      overdueItems,
      typeDistribution,
      priorityDistribution,
      statusDistribution,
      weeklyTrend,
      projectPerformance,
      velocity,
      avgVelocity
    };
  }, [filteredWorkItems, projects, reportScope]);

  // Per-Employee Analytics Calculations
  const employeeAnalytics = useMemo(() => {
    const items = filteredWorkItems;
    const now = new Date();

    const stats = allUsers.map(user => {
      const userItems = items.filter((item: any) => 
        item.assigneeId != null && String(item.assigneeId) === String(user.id)
      );

      const completed = userItems.filter((i: any) => i.status === 'DONE');
      const inProgress = userItems.filter((i: any) => i.status === 'IN_PROGRESS');
      const todo = userItems.filter((i: any) => i.status === 'TODO');
      const onHold = userItems.filter((i: any) => i.status === 'ON_HOLD');

      const estHours = userItems.reduce((sum: number, i: any) => sum + parseHours(i.estimate), 0);
      const actualHours = userItems.reduce((sum: number, i: any) => sum + parseHours(i.actualHours), 0);

      const overdueCount = userItems.filter((i: any) => {
        if (i.status === 'DONE' || !i.endDate) return false;
        const d = typeof i.endDate === 'string' ? parseISO(i.endDate) : i.endDate;
        return isValid(d) && isBefore(d, now);
      }).length;

      const totalTasks = userItems.length;
      const progressRate = totalTasks > 0 ? Math.round((completed.length / totalTasks) * 100) : 0;
      const hoursVariance = actualHours - estHours;

      return {
        userId: user.id,
        name: user.fullName || user.username || 'Unnamed Employee',
        email: user.email || 'No email',
        role: user.role || 'USER',
        avatarUrl: user.avatarUrl,
        totalTasks,
        completedCount: completed.length,
        inProgressCount: inProgress.length,
        todoCount: todo.length,
        onHoldCount: onHold.length,
        estHours,
        actualHours,
        hoursVariance,
        progressRate,
        overdueCount,
        isActive: totalTasks > 0
      };
    });

    const activeEmployees = stats.filter(s => s.isActive).sort((a, b) => b.totalTasks - a.totalTasks);

    const unassignedItems = items.filter((item: any) => 
      !item.assigneeId || item.assigneeId === 'unassigned' || !allUsers.some(u => String(u.id) === String(item.assigneeId))
    );

    const unassignedStats = unassignedItems.length > 0 ? {
      userId: 'unassigned',
      name: 'Unassigned Items',
      email: 'Tasks without assigned owner',
      role: 'UNASSIGNED',
      avatarUrl: null,
      totalTasks: unassignedItems.length,
      completedCount: unassignedItems.filter((i: any) => i.status === 'DONE').length,
      inProgressCount: unassignedItems.filter((i: any) => i.status === 'IN_PROGRESS').length,
      todoCount: unassignedItems.filter((i: any) => i.status === 'TODO').length,
      onHoldCount: unassignedItems.filter((i: any) => i.status === 'ON_HOLD').length,
      estHours: unassignedItems.reduce((sum: number, i: any) => sum + parseHours(i.estimate), 0),
      actualHours: unassignedItems.reduce((sum: number, i: any) => sum + parseHours(i.actualHours), 0),
      hoursVariance: 0,
      progressRate: unassignedItems.length > 0 ? Math.round((unassignedItems.filter((i: any) => i.status === 'DONE').length / unassignedItems.length) * 100) : 0,
      overdueCount: unassignedItems.filter((i: any) => {
        if (i.status === 'DONE' || !i.endDate) return false;
        const d = typeof i.endDate === 'string' ? parseISO(i.endDate) : i.endDate;
        return isValid(d) && isBefore(d, now);
      }).length,
      isActive: true
    } : null;

    const totalEst = stats.reduce((sum, s) => sum + s.estHours, 0) + (unassignedStats ? unassignedStats.estHours : 0);
    const totalActual = stats.reduce((sum, s) => sum + s.actualHours, 0) + (unassignedStats ? unassignedStats.actualHours : 0);
    const totalDone = stats.reduce((sum, s) => sum + s.completedCount, 0) + (unassignedStats ? unassignedStats.completedCount : 0);
    const totalInProg = stats.reduce((sum, s) => sum + s.inProgressCount, 0) + (unassignedStats ? unassignedStats.inProgressCount : 0);
    const activeEmployeesCount = activeEmployees.length;

    return {
      allEmployees: stats,
      activeEmployees,
      unassigned: unassignedStats,
      totalEst,
      totalActual,
      totalDone,
      totalInProg,
      activeEmployeesCount
    };
  }, [filteredWorkItems, allUsers]);

  // Automatically select the top active employee if none selected yet
  const effectiveEmployeeId = useMemo(() => {
    if (selectedEmployeeId) return selectedEmployeeId;
    if (employeeAnalytics.activeEmployees.length > 0) {
      return String(employeeAnalytics.activeEmployees[0].userId);
    }
    return 'all';
  }, [selectedEmployeeId, employeeAnalytics.activeEmployees]);

  // Selected Employee Object
  const currentSelectedEmployee = useMemo(() => {
    if (effectiveEmployeeId === 'all') {
      return {
        userId: 'all',
        name: 'All Active Employees',
        email: 'Aggregated view of all active employees',
        role: 'TEAM',
        avatarUrl: null,
        totalTasks: employeeAnalytics.activeEmployees.reduce((sum, e) => sum + e.totalTasks, 0),
        completedCount: employeeAnalytics.totalDone,
        inProgressCount: employeeAnalytics.totalInProg,
        estHours: employeeAnalytics.totalEst,
        actualHours: employeeAnalytics.totalActual,
        progressRate: employeeAnalytics.totalDone > 0 ? Math.round((employeeAnalytics.totalDone / (employeeAnalytics.activeEmployees.reduce((sum, e) => sum + e.totalTasks, 0) || 1)) * 100) : 0,
        hoursVariance: employeeAnalytics.totalActual - employeeAnalytics.totalEst
      };
    }
    return employeeAnalytics.allEmployees.find(e => String(e.userId) === String(effectiveEmployeeId)) || null;
  }, [effectiveEmployeeId, employeeAnalytics]);

  // Work items for the selected employee
  const selectedEmployeeTasks = useMemo(() => {
    if (effectiveEmployeeId === 'all') {
      return filteredWorkItems.filter((item: any) => item.assigneeId != null);
    }
    return filteredWorkItems.filter((item: any) => String(item.assigneeId) === String(effectiveEmployeeId));
  }, [filteredWorkItems, effectiveEmployeeId]);

  // Helper to extract Date object from task
  const getTaskDate = (item: any): Date | null => {
    const rawDate = item.completedAt || item.startDate || item.createdAt || item.updatedAt;
    if (!rawDate) return null;
    const d = typeof rawDate === 'string' ? parseISO(rawDate) : rawDate;
    return isValid(d) ? d : null;
  };

  // Helper to extract month number (1..12) from task dates
  const getTaskMonthNumber = (item: any): number => {
    const d = getTaskDate(item);
    if (!d) return 0;
    return d.getMonth() + 1; // 1 to 12
  };

  // Core Timeframe Filter Evaluator
  const isTaskInTimeframe = (item: any): boolean => {
    const d = getTaskDate(item);
    const now = new Date();

    if (!d) {
      return timeframeType === 'all' || (timeframeType === 'monthly' && selectedMonthNum === 0);
    }

    if (timeframeType === 'all') {
      return true;
    }

    if (timeframeType === 'weekly') {
      if (weeklyFilter === 'this_week') {
        const start = startOfWeek(now, { weekStartsOn: 1 });
        const end = endOfWeek(now, { weekStartsOn: 1 });
        return d >= start && d <= end;
      } else if (weeklyFilter === 'last_week') {
        const prevWeek = addWeeks(now, -1);
        const start = startOfWeek(prevWeek, { weekStartsOn: 1 });
        const end = endOfWeek(prevWeek, { weekStartsOn: 1 });
        return d >= start && d <= end;
      } else { // last 7 days
        const sevenDaysAgo = subDays(now, 7);
        return d >= sevenDaysAgo && d <= now;
      }
    }

    if (timeframeType === 'monthly') {
      if (selectedMonthNum === 0) return true;
      return d.getMonth() + 1 === selectedMonthNum;
    }

    if (timeframeType === '3months') {
      const threeMonthsAgo = subMonths(now, 3);
      return d >= threeMonthsAgo && d <= now;
    }

    if (timeframeType === 'quarterly') {
      const month = d.getMonth() + 1;
      if (quarterFilter === 'all') return true;
      if (quarterFilter === 'Q1') return month >= 1 && month <= 3;
      if (quarterFilter === 'Q2') return month >= 4 && month <= 6;
      if (quarterFilter === 'Q3') return month >= 7 && month <= 9;
      if (quarterFilter === 'Q4') return month >= 10 && month <= 12;
      return true;
    }

    if (timeframeType === '6months') {
      if (sixMonthsFilter === 'last_6_months') {
        const sixMonthsAgo = subMonths(now, 6);
        return d >= sixMonthsAgo && d <= now;
      } else if (sixMonthsFilter === 'H1') {
        const month = d.getMonth() + 1;
        return month >= 1 && month <= 6;
      } else if (sixMonthsFilter === 'H2') {
        const month = d.getMonth() + 1;
        return month >= 7 && month <= 12;
      }
      return true;
    }

    if (timeframeType === 'annual') {
      if (annualYearFilter === 'all') return true;
      return String(d.getFullYear()) === String(annualYearFilter);
    }

    if (timeframeType === 'custom') {
      if (!customStartDate && !customEndDate) return true;
      if (customStartDate && !customEndDate) {
        const start = parseISO(customStartDate);
        return isValid(start) ? d >= start : true;
      }
      if (!customStartDate && customEndDate) {
        const end = parseISO(customEndDate);
        const endOfDayDate = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59);
        return isValid(end) ? d <= endOfDayDate : true;
      }
      const start = parseISO(customStartDate);
      const end = parseISO(customEndDate);
      const endOfDayDate = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59);
      return isValid(start) && isValid(end) ? d >= start && d <= endOfDayDate : true;
    }

    return true;
  };

  // Human-readable description of current timeframe
  const getTimeframeLabel = (): string => {
    if (timeframeType === 'all') return 'All Time (No date restrictions)';
    if (timeframeType === 'weekly') {
      if (weeklyFilter === 'this_week') return 'Current Week';
      if (weeklyFilter === 'last_week') return 'Last Week';
      return 'Past 7 Days';
    }
    if (timeframeType === 'monthly') {
      if (selectedMonthNum === 0) return 'All Months (1-12)';
      const m = MONTHS_LIST.find(x => x.num === selectedMonthNum);
      return m ? `Month ${m.num} (${m.name})` : `Month ${selectedMonthNum}`;
    }
    if (timeframeType === '3months') return 'Past 3 Months (Rolling 90 Days)';
    if (timeframeType === 'quarterly') {
      if (quarterFilter === 'all') return 'All Quarters (Q1 - Q4)';
      const qDesc = quarterFilter === 'Q1' ? 'Jan-Mar' : quarterFilter === 'Q2' ? 'Apr-Jun' : quarterFilter === 'Q3' ? 'Jul-Sep' : 'Oct-Dec';
      return `${quarterFilter} (${qDesc})`;
    }
    if (timeframeType === '6months') {
      if (sixMonthsFilter === 'last_6_months') return 'Past 6 Months';
      return sixMonthsFilter === 'H1' ? 'Half 1 (H1: Jan - Jun)' : 'Half 2 (H2: Jul - Dec)';
    }
    if (timeframeType === 'annual') {
      return annualYearFilter === 'all' ? 'All Years' : `Annual (${annualYearFilter})`;
    }
    if (timeframeType === 'custom') {
      if (customStartDate && customEndDate) return `Custom: ${customStartDate} to ${customEndDate}`;
      if (customStartDate) return `Custom: From ${customStartDate}`;
      if (customEndDate) return `Custom: Up to ${customEndDate}`;
      return 'Custom Date Range (Select dates)';
    }
    return 'All Time';
  };

  // Group selected employee's tasks by Month 1, 2, 3, 4 ... 12
  const monthWiseData = useMemo(() => {
    const tasks = selectedEmployeeTasks;

    const months = MONTHS_LIST.map(m => {
      const monthTasks = tasks.filter(t => getTaskMonthNumber(t) === m.num);
      const completed = monthTasks.filter(t => t.status === 'DONE');
      const inProgress = monthTasks.filter(t => t.status === 'IN_PROGRESS');
      const todo = monthTasks.filter(t => t.status === 'TODO');
      const onHold = monthTasks.filter(t => t.status === 'ON_HOLD');

      const estHours = monthTasks.reduce((sum, t) => sum + parseHours(t.estimate), 0);
      const actualHours = monthTasks.reduce((sum, t) => sum + parseHours(t.actualHours), 0);
      const completionRate = monthTasks.length > 0 ? Math.round((completed.length / monthTasks.length) * 100) : 0;
      const hoursVariance = actualHours - estHours;

      return {
        monthNum: m.num,
        name: m.name,
        short: m.short,
        label: m.label,
        tasks: monthTasks,
        totalTasks: monthTasks.length,
        completedCount: completed.length,
        inProgressCount: inProgress.length,
        todoCount: todo.length,
        onHoldCount: onHold.length,
        estHours,
        actualHours,
        hoursVariance,
        completionRate,
        hasActivity: monthTasks.length > 0
      };
    });

    return {
      months,
      activeMonths: months.filter(m => m.hasActivity)
    };
  }, [selectedEmployeeTasks]);

  // Displayed tasks for the selected employee after timeframe filter and status filter
  const displayedTimeframeTasks = useMemo(() => {
    let tasks = selectedEmployeeTasks;

    // Apply active timeframe filter
    tasks = tasks.filter(t => isTaskInTimeframe(t));

    // Apply status filter
    if (monthlyStatusFilter !== 'ALL') {
      tasks = tasks.filter(t => t.status === monthlyStatusFilter);
    }

    return tasks;
  }, [
    selectedEmployeeTasks, 
    timeframeType, 
    weeklyFilter, 
    selectedMonthNum, 
    quarterFilter, 
    sixMonthsFilter, 
    annualYearFilter, 
    customStartDate, 
    customEndDate, 
    monthlyStatusFilter
  ]);

  // Aggregate stats for the current timeframe selection
  const timeframeMetrics = useMemo(() => {
    const tasks = displayedTimeframeTasks;
    const completed = tasks.filter(t => t.status === 'DONE');
    const inProgress = tasks.filter(t => t.status === 'IN_PROGRESS');
    const todo = tasks.filter(t => t.status === 'TODO');
    const onHold = tasks.filter(t => t.status === 'ON_HOLD');

    const totalEst = tasks.reduce((sum, t) => sum + parseHours(t.estimate), 0);
    const totalActual = tasks.reduce((sum, t) => sum + parseHours(t.actualHours), 0);
    const rate = tasks.length > 0 ? Math.round((completed.length / tasks.length) * 100) : 0;
    const variance = totalActual - totalEst;

    return {
      totalTasks: tasks.length,
      completedCount: completed.length,
      inProgressCount: inProgress.length,
      todoCount: todo.length,
      onHoldCount: onHold.length,
      totalEst,
      totalActual,
      rate,
      variance
    };
  }, [displayedTimeframeTasks]);

  // Filtered and sorted employee list for table display (Summary Mode)
  const displayedEmployees = useMemo(() => {
    let list = employeeAnalytics.allEmployees;

    if (activeOnly) {
      list = list.filter(e => e.isActive);
    }

    if (employeeSearch.trim()) {
      const q = employeeSearch.toLowerCase().trim();
      list = list.filter(e => 
        e.name.toLowerCase().includes(q) || 
        e.email.toLowerCase().includes(q) ||
        e.role.toLowerCase().includes(q)
      );
    }

    return [...list].sort((a, b) => {
      let valA: any = a[sortField];
      let valB: any = b[sortField];
      if (sortField === 'completed') {
        valA = a.completedCount;
        valB = b.completedCount;
      } else if (sortField === 'inProgress') {
        valA = a.inProgressCount;
        valB = b.inProgressCount;
      } else if (sortField === 'progress') {
        valA = a.progressRate;
        valB = b.progressRate;
      }

      if (typeof valA === 'string') {
        return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      return sortAsc ? valA - valB : valB - valA;
    });
  }, [employeeAnalytics, activeOnly, employeeSearch, sortField, sortAsc]);

  // CSV Export for the selected employee's timeframe report
  const handleExportCsv = () => {
    if (!currentSelectedEmployee || displayedTimeframeTasks.length === 0) {
      toast({
        title: "No Data to Export",
        description: "There are no tasks available in the current selection.",
        variant: "destructive"
      });
      return;
    }

    const headers = ["Task ID", "Title", "Project", "Type", "Status", "Priority", "Est Hours", "Actual Hours", "Date Completed / Updated"];
    const rows = displayedTimeframeTasks.map(t => [
      t.externalId || t.id,
      `"${(t.title || '').replace(/"/g, '""')}"`,
      `"${(t.projectName || '').replace(/"/g, '""')}"`,
      t.type,
      t.status,
      t.priority || 'MEDIUM',
      t.estimate || 0,
      t.actualHours || 0,
      t.completedAt || t.updatedAt || t.createdAt || ''
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    const filenameTimeframe = timeframeType === 'custom' 
      ? `Custom_${customStartDate || 'start'}_to_${customEndDate || 'end'}`
      : timeframeType;

    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${currentSelectedEmployee.name.replace(/\s+/g, '_')}_${filenameTimeframe}_Task_Report.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast({
      title: "CSV Export Complete",
      description: `Exported ${displayedTimeframeTasks.length} tasks for ${currentSelectedEmployee.name}.`,
    });
  };

  // Generate dynamic AI Insights
  const aiReport = useMemo(() => {
    const active = employeeAnalytics.allEmployees.filter(e => e.isActive);
    const totalEst = employeeAnalytics.totalEst;
    const totalActual = employeeAnalytics.totalActual;
    const totalTasks = filteredWorkItems.length;
    const totalDone = employeeAnalytics.totalDone;
    const totalInProg = employeeAnalytics.totalInProg;
    const overallRate = totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0;

    const topPerformers = [...active]
      .filter(e => e.completedCount > 0)
      .sort((a, b) => b.completedCount - a.completedCount || b.progressRate - a.progressRate)
      .slice(0, 3);

    const overloadedEmployees = active.filter(e => e.inProgressCount >= 3 || e.overdueCount > 0);
    const overtimeEmployees = active.filter(e => e.estHours > 0 && e.actualHours > e.estHours * 1.15);

    const currentScopeName = reportScope === 'workspace' 
      ? 'Entire Workspace' 
      : (projects.find(p => p.id === parseInt(selectedProject || '0'))?.name || 'Selected Project');

    const insightsText = `AI Employee Workload & Progress Analysis Report
Scope: ${currentScopeName}
Generated On: ${format(new Date(), 'PPpp')}

Executive Summary:
- Total Work Items Tracked: ${totalTasks}
- Overall Completion Rate: ${overallRate}% (${totalDone} Done, ${totalInProg} In Progress)
- Active Team Members: ${active.length} contributors
- Estimated Hours Budget: ${totalEst.toFixed(1)} hrs | Actual Hours Spent: ${totalActual.toFixed(1)} hrs
- Hours Variance: ${totalActual > totalEst ? `+${(totalActual - totalEst).toFixed(1)} hrs (Over-budget)` : `${(totalEst - totalActual).toFixed(1)} hrs under budget`}

Top Contributors:
${topPerformers.map(p => `• ${p.name}: ${p.completedCount} tasks completed (${p.progressRate}% completion rate), ${p.actualHours.toFixed(1)} hrs logged`).join('\n') || '• No completed tasks logged yet.'}

Workload & Bottleneck Warnings:
${overloadedEmployees.map(e => `• ${e.name}: ${e.inProgressCount} tasks currently in-progress, ${e.overdueCount} overdue task(s). Consider redistributing tickets.`).join('\n') || '• No severe workload bottlenecks detected.'}

Time Estimation Accuracy:
${overtimeEmployees.map(e => `• ${e.name}: Logged ${e.actualHours.toFixed(1)}h vs estimated ${e.estHours.toFixed(1)}h (+${(e.actualHours - e.estHours).toFixed(1)}h variance).`).join('\n') || '• Team tasks are generally within estimated hours.'}

Strategic Recommendations:
1. Rebalance In-Progress Load: Encourage developers to limit concurrent work items to max 2 active tasks to increase sprint completion velocity.
2. Calibration of Time Estimates: Actual hours tracking indicates variance of ${Math.abs(totalActual - totalEst).toFixed(1)}h; adjust story point baselines in upcoming grooming.
3. Prompt Status Updates: Ensure employees log daily actual hours when moving tasks to DONE to maintain accurate burn-down reporting.`;

    return {
      scopeName: currentScopeName,
      totalTasks,
      overallRate,
      topPerformers,
      overloadedEmployees,
      overtimeEmployees,
      rawText: insightsText
    };
  }, [employeeAnalytics, filteredWorkItems, reportScope, selectedProject, projects]);

  const handleCopyAiReport = () => {
    navigator.clipboard.writeText(aiReport.rawText);
    setCopiedAiReport(true);
    toast({
      title: "Report Copied to Clipboard",
      description: "AI Employee Analysis summary is ready to paste into Slack, Docs, or Email.",
    });
    setTimeout(() => setCopiedAiReport(false), 2500);
  };

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  if (filteredProjects.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="text-center">
          <AlertCircle className="w-12 h-12 text-yellow-500 mx-auto mb-4" />
          <h3 className="text-xl font-semibold mb-2">No Projects Found</h3>
          <p className="text-neutral-600 mb-4">You don't have any projects to report on yet.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-8">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-6">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight text-gray-900">Reports & Analytics</h1>
            <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700 text-xs font-semibold px-2.5 py-0.5">
              Live Metrics
            </Badge>
          </div>
          <p className="text-gray-600 mt-1">Comprehensive insights into project performance, employee workloads, and sprint velocity</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-3">
          {/* AI Insights Button with Star Symbol */}
          <Button
            onClick={() => setIsAiModalOpen(true)}
            className="bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 hover:from-purple-700 hover:to-indigo-700 text-white shadow-md hover:shadow-indigo-200 hover:shadow-lg flex items-center gap-2 px-4 py-2 font-medium transition-all duration-200"
            title="Generate AI Employee Workload & Progress Report"
          >
            <div className="flex items-center">
              <Sparkles className="w-4 h-4 text-amber-300 fill-amber-300 animate-pulse" />
              <Star className="w-3.5 h-3.5 text-amber-300 fill-amber-300 -ml-1.5" />
            </div>
            <span>AI Employee Insights</span>
          </Button>

          {/* Scope Toggle */}
          <div className="flex border rounded-lg overflow-hidden bg-gray-50 p-0.5 shadow-sm">
            <Button
              variant={reportScope === 'workspace' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setReportScope('workspace')}
              className={cn("rounded-md font-medium text-xs h-8 px-3.5", reportScope === 'workspace' ? "shadow-sm" : "text-gray-600 hover:text-gray-900")}
            >
              Workspace
            </Button>
            <Button
              variant={reportScope === 'project' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setReportScope('project')}
              className={cn("rounded-md font-medium text-xs h-8 px-3.5", reportScope === 'project' ? "shadow-sm" : "text-gray-600 hover:text-gray-900")}
            >
              Project
            </Button>
          </div>
          
          {/* Project Selector */}
          {reportScope === 'project' && (
            <Combobox
              options={(isAdminOrScrum
                ? filteredProjects
                : filteredProjects.filter(project =>
                    allWorkItems.some(item => 
                      item.projectId === project.id && 
                      item.assigneeId === currentUser?.id
                    )
                  )
              ).map(project => ({
                value: project.id.toString(),
                label: project.name
              }))}
              value={selectedProject || ""}
              onValueChange={(value) => setSelectedProject(value || null)}
              placeholder="Search and select project..."
              searchPlaceholder="Search projects..."
              emptyText="No accessible projects found."
              className="w-64 shadow-sm"
            />
          )}
        </div>
      </div>

      {/* Key Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
        <Card className="shadow-sm border-gray-200 hover:border-blue-300 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-gray-700">Total Items</CardTitle>
            <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center">
              <Target className="h-4 w-4 text-blue-600" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-gray-900">{analytics.totalItems}</div>
            <p className="text-xs text-gray-500 mt-1">Work items tracked</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-gray-200 hover:border-green-300 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-gray-700">Completion Rate</CardTitle>
            <div className="w-8 h-8 rounded-full bg-green-50 flex items-center justify-center">
              <TrendingUp className="h-4 w-4 text-green-600" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-700">{analytics.completionRate}%</div>
            <p className="text-xs text-gray-500 mt-1">{analytics.completedItems} completed tasks</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-gray-200 hover:border-blue-300 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-gray-700">In Progress</CardTitle>
            <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center">
              <Activity className="h-4 w-4 text-blue-600" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">{analytics.inProgressItems}</div>
            <p className="text-xs text-gray-500 mt-1">Active tickets</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-gray-200 hover:border-red-300 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-gray-700">Overdue</CardTitle>
            <div className="w-8 h-8 rounded-full bg-red-50 flex items-center justify-center">
              <AlertTriangle className="h-4 w-4 text-red-600" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">{analytics.overdueItems}</div>
            <p className="text-xs text-gray-500 mt-1">Need immediate attention</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-gray-200 hover:border-purple-300 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-gray-700">Avg Velocity</CardTitle>
            <div className="w-8 h-8 rounded-full bg-purple-50 flex items-center justify-center">
              <Clock className="h-4 w-4 text-purple-600" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-purple-700">{analytics.avgVelocity}</div>
            <p className="text-xs text-gray-500 mt-1">Completed items / week</p>
          </CardContent>
        </Card>
      </div>

      {/* Main Navigation Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="bg-gray-100 p-1 rounded-lg border max-w-2xl grid grid-cols-4">
          <TabsTrigger value="overview" className="text-xs sm:text-sm font-medium">Overview</TabsTrigger>
          <TabsTrigger value="employees" className="text-xs sm:text-sm font-medium flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            <span>Employee Analytics</span>
          </TabsTrigger>
          <TabsTrigger value="trends" className="text-xs sm:text-sm font-medium">Trends</TabsTrigger>
          <TabsTrigger value="distribution" className="text-xs sm:text-sm font-medium">Distribution</TabsTrigger>
        </TabsList>

        {/* ── OVERVIEW TAB ────────────────────────────────────────────── */}
        <TabsContent value="overview" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Status Distribution Pie Chart */}
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="flex items-center text-base font-semibold">
                  <PieChartIcon className="h-4 w-4 mr-2 text-indigo-600" />
                  Status Distribution
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={analytics.statusDistribution}
                        cx="50%"
                        cy="50%"
                        outerRadius={80}
                        fill="#8884d8"
                        dataKey="value"
                        label={({ name, value, percent }) => 
                          `${name}: ${value} (${(percent * 100).toFixed(0)}%)`
                        }
                      >
                        {analytics.statusDistribution.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            {/* Work Item Types */}
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="flex items-center text-base font-semibold">
                  <BarChart3 className="h-4 w-4 mr-2 text-blue-600" />
                  Work Item Types
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {analytics.typeDistribution.map((type) => (
                    <div key={type.name} className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-sm text-gray-800">{type.name}</span>
                        <div className="flex items-center space-x-2">
                          <span className="text-xs text-gray-600">
                            {type.completed}/{type.total} completed
                          </span>
                          <Badge 
                            variant="secondary"
                            className={cn(
                              "text-xs font-semibold",
                              type.completionRate >= 80 ? "bg-green-100 text-green-800" :
                              type.completionRate >= 50 ? "bg-yellow-100 text-yellow-800" :
                              "bg-red-100 text-red-800"
                            )}
                          >
                            {type.completionRate}%
                          </Badge>
                        </div>
                      </div>
                      <div className="w-full bg-gray-200 rounded-full h-2">
                        <div 
                          className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                          style={{ width: `${type.completionRate}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Quick Employee Summary Spotlight on Overview */}
          <Card className="shadow-sm border border-indigo-100 bg-gradient-to-br from-white to-indigo-50/20">
            <CardHeader className="flex flex-row items-center justify-between border-b pb-4">
              <div>
                <CardTitle className="text-lg font-bold text-gray-900 flex items-center gap-2">
                  <Users className="w-5 h-5 text-indigo-600" />
                  <span>Team Workload & Employee Progress Spotlight</span>
                </CardTitle>
                <CardDescription className="mt-1">
                  Summary of task progress, actual vs estimated hours logged per employee
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={() => setIsAiModalOpen(true)}
                  className="border-purple-200 text-purple-700 hover:bg-purple-50 flex items-center gap-1.5 shadow-sm"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  <Star className="w-3 h-3 text-amber-500 fill-amber-500 -ml-1" />
                  <span>AI Summary</span>
                </Button>
                <Button 
                  variant="default" 
                  size="sm" 
                  onClick={() => setActiveTab('employees')}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1"
                >
                  <span>View All Employee Analytics</span>
                  <ArrowRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                <div className="bg-white p-3.5 rounded-lg border shadow-xs">
                  <span className="text-xs text-gray-500 font-medium">Active Contributors</span>
                  <div className="text-xl font-bold text-gray-900 mt-1">{employeeAnalytics.activeEmployeesCount}</div>
                </div>
                <div className="bg-white p-3.5 rounded-lg border shadow-xs">
                  <span className="text-xs text-gray-500 font-medium">Tasks In Progress</span>
                  <div className="text-xl font-bold text-blue-600 mt-1">{employeeAnalytics.totalInProg}</div>
                </div>
                <div className="bg-white p-3.5 rounded-lg border shadow-xs">
                  <span className="text-xs text-gray-500 font-medium">Total Est. Hours</span>
                  <div className="text-xl font-bold text-indigo-600 mt-1">{employeeAnalytics.totalEst.toFixed(1)}h</div>
                </div>
                <div className="bg-white p-3.5 rounded-lg border shadow-xs">
                  <span className="text-xs text-gray-500 font-medium">Total Actual Hours</span>
                  <div className="text-xl font-bold text-green-600 mt-1">{employeeAnalytics.totalActual.toFixed(1)}h</div>
                </div>
              </div>

              {/* Top 5 Employee Preview Table */}
              <div className="rounded-lg border bg-white overflow-hidden">
                <Table>
                  <TableHeader className="bg-gray-50">
                    <TableRow>
                      <TableHead className="font-semibold text-xs text-gray-700">Employee</TableHead>
                      <TableHead className="font-semibold text-xs text-gray-700 text-center">Completed</TableHead>
                      <TableHead className="font-semibold text-xs text-gray-700 text-center">In Progress</TableHead>
                      <TableHead className="font-semibold text-xs text-gray-700 text-center">Est. Hours</TableHead>
                      <TableHead className="font-semibold text-xs text-gray-700 text-center">Actual Hours</TableHead>
                      <TableHead className="font-semibold text-xs text-gray-700">Progress Report</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {displayedEmployees.slice(0, 5).map((emp) => (
                      <TableRow key={emp.userId} className="hover:bg-gray-50/80">
                        <TableCell className="py-2.5">
                          <div className="flex items-center gap-2.5">
                            <Avatar className="h-8 w-8 text-xs font-semibold bg-indigo-100 text-indigo-700">
                              <AvatarImage src={emp.avatarUrl || ''} />
                              <AvatarFallback className="bg-indigo-100 text-indigo-800">
                                {emp.name.substring(0, 2).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <div className="font-medium text-xs text-gray-900">{emp.name}</div>
                              <div className="text-[11px] text-gray-500">{emp.email}</div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-center py-2.5">
                          <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200 font-semibold text-xs">
                            {emp.completedCount}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center py-2.5">
                          <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 font-semibold text-xs">
                            {emp.inProgressCount}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center text-xs font-medium text-gray-700 py-2.5">
                          {emp.estHours.toFixed(1)}h
                        </TableCell>
                        <TableCell className="text-center text-xs font-bold text-gray-900 py-2.5">
                          {emp.actualHours.toFixed(1)}h
                        </TableCell>
                        <TableCell className="py-2.5 w-48">
                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px] font-medium text-gray-600">
                              <span>{emp.completedCount}/{emp.totalTasks} done</span>
                              <span className={cn(
                                emp.progressRate >= 80 ? "text-green-600 font-bold" :
                                emp.progressRate >= 50 ? "text-blue-600 font-bold" : "text-amber-600"
                              )}>{emp.progressRate}%</span>
                            </div>
                            <Progress value={emp.progressRate} className="h-1.5" />
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── EMPLOYEE ANALYTICS TAB (WITH WEEKLY, MONTHLY, 3-MONTHS, QUARTERLY, 6-MONTHS, ANNUAL & CUSTOM DATE FILTERS) ─ */}
        <TabsContent value="employees" className="space-y-6">
          {/* Top Banner with AI Action Card */}
          <Card className="shadow-sm border-purple-100 bg-gradient-to-r from-purple-50/70 via-indigo-50/40 to-blue-50/60">
            <CardContent className="p-6">
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-purple-600 flex items-center justify-center text-white shadow-xs">
                      <Sparkles className="w-4 h-4 text-amber-300 fill-amber-300" />
                    </div>
                    <h2 className="text-xl font-bold text-gray-900">
                      Employee Workload & Timeframe Task Analysis
                    </h2>
                    <Badge className="bg-purple-100 text-purple-800 border-purple-200 text-xs font-semibold">
                      Admin Insights
                    </Badge>
                  </div>
                  <p className="text-sm text-gray-600 max-w-3xl">
                    Filter employee performance by Weekly, Monthly (Month 1, 2, 3, 4...), 3-Months, Quarterly, 6-Months, Annual, or Custom Date ranges in complete report format.
                  </p>
                </div>
                
                {/* AI Button with Star Symbol */}
                <div className="flex items-center gap-2">
                  <Button
                    onClick={() => setIsAiModalOpen(true)}
                    className="bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 hover:from-purple-700 hover:to-indigo-700 text-white shadow-md hover:shadow-lg flex items-center gap-2 px-4 py-2 font-semibold text-sm transition-all"
                  >
                    <Sparkles className="w-4 h-4 text-amber-300 fill-amber-300 animate-pulse" />
                    <Star className="w-4 h-4 text-amber-300 fill-amber-300 -ml-1.5" />
                    <span>Generate AI Report</span>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Sub-view Navigation Controls: Active Employee Dropdown + View Mode */}
          <Card className="shadow-sm border-gray-200 bg-white">
            <CardContent className="p-4 sm:p-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                
                {/* ACTIVE EMPLOYEE DROPDOWN LIST */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 flex-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-gray-800 whitespace-nowrap">
                    <Users className="w-4 h-4 text-indigo-600" />
                    <span>Active Employee:</span>
                  </div>

                  <div className="w-full sm:w-80">
                    <Select
                      value={effectiveEmployeeId}
                      onValueChange={(val) => {
                        setSelectedEmployeeId(val);
                        setEmployeeSubView('monthly');
                      }}
                    >
                      <SelectTrigger className="w-full font-medium h-10 border-gray-300 shadow-xs focus:ring-indigo-500">
                        <SelectValue placeholder="Select active employee..." />
                      </SelectTrigger>
                      <SelectContent className="max-h-72">
                        <SelectItem value="all" className="font-semibold text-indigo-700">
                          👥 All Active Employees ({employeeAnalytics.activeEmployees.length})
                        </SelectItem>
                        {employeeAnalytics.activeEmployees.map((emp) => (
                          <SelectItem key={emp.userId} value={String(emp.userId)}>
                            <div className="flex items-center justify-between w-full gap-3">
                              <span className="font-medium text-gray-900">{emp.name}</span>
                              <span className="text-xs text-gray-500 font-normal">
                                ({emp.totalTasks} tasks • {emp.completedCount} done)
                              </span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Sub-view switcher: Individual Month-wise Report vs All Team Table */}
                <div className="flex items-center gap-2">
                  <div className="flex border rounded-lg overflow-hidden bg-gray-50 p-0.5 shadow-xs">
                    <Button
                      variant={employeeSubView === 'monthly' ? 'default' : 'ghost'}
                      size="sm"
                      onClick={() => setEmployeeSubView('monthly')}
                      className={cn(
                        "text-xs font-semibold h-8 px-3.5 flex items-center gap-1.5",
                        employeeSubView === 'monthly' ? "bg-indigo-600 text-white shadow-xs" : "text-gray-600 hover:text-gray-900"
                      )}
                    >
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span>Timeframe & Task Report</span>
                    </Button>
                    <Button
                      variant={employeeSubView === 'summary' ? 'default' : 'ghost'}
                      size="sm"
                      onClick={() => setEmployeeSubView('summary')}
                      className={cn(
                        "text-xs font-semibold h-8 px-3.5 flex items-center gap-1.5",
                        employeeSubView === 'summary' ? "bg-indigo-600 text-white shadow-xs" : "text-gray-600 hover:text-gray-900"
                      )}
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Team Comparison Table</span>
                    </Button>
                  </div>

                  {employeeSubView === 'monthly' && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleExportCsv}
                      className="border-gray-300 text-gray-700 hover:bg-gray-50 h-8 text-xs flex items-center gap-1.5 shadow-xs"
                      title="Download CSV task report"
                    >
                      <Download className="w-3.5 h-3.5 text-gray-600" />
                      <span className="hidden sm:inline">Export CSV</span>
                    </Button>
                  )}
                </div>

              </div>
            </CardContent>
          </Card>

          {/* ── MODE 1: TIMEFRAME & TASK REPORT (WEEKLY, MONTHLY, 3-MONTHS, QUARTERLY, 6-MONTHS, ANNUAL, CUSTOM) ── */}
          {employeeSubView === 'monthly' && currentSelectedEmployee && (
            <div className="space-y-6">
              
              {/* Selected Employee Summary Card Banner */}
              <Card className="border-indigo-100 bg-white shadow-sm overflow-hidden">
                <div className="bg-gradient-to-r from-indigo-50/90 to-purple-50/50 p-5 border-b flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <Avatar className="h-12 w-12 text-sm font-bold bg-indigo-600 text-white border-2 border-white shadow-xs">
                      <AvatarImage src={currentSelectedEmployee.avatarUrl || ''} />
                      <AvatarFallback className="bg-indigo-600 text-white">
                        {currentSelectedEmployee.name.substring(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-bold text-gray-900">{currentSelectedEmployee.name}</h3>
                        <Badge className="bg-indigo-100 text-indigo-700 border-indigo-200 text-xs font-semibold">
                          {currentSelectedEmployee.role || 'ANALYST'}
                        </Badge>
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">{currentSelectedEmployee.email}</p>
                    </div>
                  </div>

                  {/* Summary metric badges (Reflects Active Timeframe) */}
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="bg-white px-3.5 py-2 rounded-lg border shadow-xs text-center min-w-[95px]">
                      <span className="text-[11px] font-medium text-gray-500 block">Total Tasks</span>
                      <span className="text-base font-bold text-gray-900">{timeframeMetrics.totalTasks}</span>
                    </div>
                    <div className="bg-white px-3.5 py-2 rounded-lg border shadow-xs text-center min-w-[95px]">
                      <span className="text-[11px] font-medium text-gray-500 block">Completed</span>
                      <span className="text-base font-bold text-green-600">{timeframeMetrics.completedCount}</span>
                    </div>
                    <div className="bg-white px-3.5 py-2 rounded-lg border shadow-xs text-center min-w-[95px]">
                      <span className="text-[11px] font-medium text-gray-500 block">In Progress</span>
                      <span className="text-base font-bold text-blue-600">{timeframeMetrics.inProgressCount}</span>
                    </div>
                    <div className="bg-white px-3.5 py-2 rounded-lg border shadow-xs text-center min-w-[95px]">
                      <span className="text-[11px] font-medium text-gray-500 block">Est. Hours</span>
                      <span className="text-base font-bold text-indigo-600">{timeframeMetrics.totalEst.toFixed(1)}h</span>
                    </div>
                    <div className="bg-white px-3.5 py-2 rounded-lg border shadow-xs text-center min-w-[95px]">
                      <span className="text-[11px] font-medium text-gray-500 block">Actual Hours</span>
                      <span className="text-base font-bold text-purple-700">{timeframeMetrics.totalActual.toFixed(1)}h</span>
                    </div>
                  </div>
                </div>

                {/* ── TIMEFRAME PRESET FILTERS TABS BAR ── */}
                <div className="p-4 bg-gray-50/90 border-b space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Select Timeframe Filter:</span>
                    </span>

                    {/* Status quick filter */}
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-gray-500 font-medium">Status:</span>
                      <Select value={monthlyStatusFilter} onValueChange={setMonthlyStatusFilter}>
                        <SelectTrigger className="h-7 text-xs w-28 bg-white border-gray-300">
                          <SelectValue placeholder="All Status" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">All Status</SelectItem>
                          <SelectItem value="DONE">Done</SelectItem>
                          <SelectItem value="IN_PROGRESS">In Progress</SelectItem>
                          <SelectItem value="TODO">To Do</SelectItem>
                          <SelectItem value="ON_HOLD">On Hold</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Primary Filter Tabs: Weekly, Monthly, 3 Months, Quarterly, 6-Months, Annual, Custom Date */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant={timeframeType === 'weekly' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setTimeframeType('weekly')}
                      className={cn(
                        "text-xs font-semibold h-8 px-3 rounded-md",
                        timeframeType === 'weekly' ? "bg-indigo-600 text-white shadow-xs" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
                      )}
                    >
                      Weekly
                    </Button>

                    <Button
                      variant={timeframeType === 'monthly' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setTimeframeType('monthly')}
                      className={cn(
                        "text-xs font-semibold h-8 px-3 rounded-md",
                        timeframeType === 'monthly' ? "bg-indigo-600 text-white shadow-xs" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
                      )}
                    >
                      Monthly
                    </Button>

                    <Button
                      variant={timeframeType === '3months' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setTimeframeType('3months')}
                      className={cn(
                        "text-xs font-semibold h-8 px-3 rounded-md",
                        timeframeType === '3months' ? "bg-indigo-600 text-white shadow-xs" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
                      )}
                    >
                      3 Months
                    </Button>

                    <Button
                      variant={timeframeType === 'quarterly' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setTimeframeType('quarterly')}
                      className={cn(
                        "text-xs font-semibold h-8 px-3 rounded-md",
                        timeframeType === 'quarterly' ? "bg-indigo-600 text-white shadow-xs" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
                      )}
                    >
                      Quarterly
                    </Button>

                    <Button
                      variant={timeframeType === '6months' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setTimeframeType('6months')}
                      className={cn(
                        "text-xs font-semibold h-8 px-3 rounded-md",
                        timeframeType === '6months' ? "bg-indigo-600 text-white shadow-xs" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
                      )}
                    >
                      6-Months
                    </Button>

                    <Button
                      variant={timeframeType === 'annual' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setTimeframeType('annual')}
                      className={cn(
                        "text-xs font-semibold h-8 px-3 rounded-md",
                        timeframeType === 'annual' ? "bg-indigo-600 text-white shadow-xs" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
                      )}
                    >
                      Annual
                    </Button>

                    <Button
                      variant={timeframeType === 'custom' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setTimeframeType('custom')}
                      className={cn(
                        "text-xs font-semibold h-8 px-3 rounded-md flex items-center gap-1.5",
                        timeframeType === 'custom' ? "bg-indigo-600 text-white shadow-xs" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
                      )}
                    >
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span>Custom Date</span>
                    </Button>

                    <Button
                      variant={timeframeType === 'all' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => {
                        setTimeframeType('all');
                        setSelectedMonthNum(0);
                      }}
                      className={cn(
                        "text-xs font-semibold h-8 px-3 rounded-md",
                        timeframeType === 'all' ? "bg-indigo-600 text-white shadow-xs" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
                      )}
                    >
                      All Time ({selectedEmployeeTasks.length})
                    </Button>
                  </div>

                  {/* ── CONTEXTUAL SUB-FILTERS PER TIMEFRAME ── */}

                  {/* 1. WEEKLY SUB-OPTIONS */}
                  {timeframeType === 'weekly' && (
                    <div className="pt-2 border-t flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-gray-600">Select Week:</span>
                      <Button
                        variant={weeklyFilter === 'this_week' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setWeeklyFilter('this_week')}
                        className={cn("text-xs h-7 px-2.5", weeklyFilter === 'this_week' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        This Week
                      </Button>
                      <Button
                        variant={weeklyFilter === 'last_week' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setWeeklyFilter('last_week')}
                        className={cn("text-xs h-7 px-2.5", weeklyFilter === 'last_week' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        Last Week
                      </Button>
                      <Button
                        variant={weeklyFilter === 'last_7_days' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setWeeklyFilter('last_7_days')}
                        className={cn("text-xs h-7 px-2.5", weeklyFilter === 'last_7_days' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        Past 7 Days
                      </Button>
                    </div>
                  )}

                  {/* 2. MONTHLY SUB-OPTIONS */}
                  {timeframeType === 'monthly' && (
                    <div className="pt-2 border-t flex items-center gap-2">
                      <span className="text-xs font-medium text-gray-600">Select Month:</span>
                      <Select 
                        value={String(selectedMonthNum)} 
                        onValueChange={(val) => setSelectedMonthNum(parseInt(val))}
                      >
                        <SelectTrigger className="h-7 text-xs w-52 bg-white border-gray-300">
                          <SelectValue placeholder="All Months" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="0">All Months ({selectedEmployeeTasks.length})</SelectItem>
                          {monthWiseData.months.map(m => (
                            <SelectItem key={m.monthNum} value={String(m.monthNum)}>
                              {m.name} {m.totalTasks > 0 ? `(${m.totalTasks} tasks)` : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {/* 3. 3-MONTHS SUB-OPTIONS */}
                  {timeframeType === '3months' && (
                    <div className="pt-2 border-t flex items-center gap-2">
                      <span className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-1 rounded-md font-medium">
                        🗓️ Showing tasks from the past 90 days (Rolling 3 Months)
                      </span>
                    </div>
                  )}

                  {/* 4. QUARTERLY SUB-OPTIONS (Q1, Q2, Q3, Q4) */}
                  {timeframeType === 'quarterly' && (
                    <div className="pt-2 border-t flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-gray-600">Select Quarter:</span>
                      <Button
                        variant={quarterFilter === 'all' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setQuarterFilter('all')}
                        className={cn("text-xs h-7 px-2.5", quarterFilter === 'all' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        All Quarters
                      </Button>
                      <Button
                        variant={quarterFilter === 'Q1' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setQuarterFilter('Q1')}
                        className={cn("text-xs h-7 px-2.5", quarterFilter === 'Q1' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        Q1 (Jan - Mar)
                      </Button>
                      <Button
                        variant={quarterFilter === 'Q2' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setQuarterFilter('Q2')}
                        className={cn("text-xs h-7 px-2.5", quarterFilter === 'Q2' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        Q2 (Apr - Jun)
                      </Button>
                      <Button
                        variant={quarterFilter === 'Q3' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setQuarterFilter('Q3')}
                        className={cn("text-xs h-7 px-2.5", quarterFilter === 'Q3' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        Q3 (Jul - Sep)
                      </Button>
                      <Button
                        variant={quarterFilter === 'Q4' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setQuarterFilter('Q4')}
                        className={cn("text-xs h-7 px-2.5", quarterFilter === 'Q4' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        Q4 (Oct - Dec)
                      </Button>
                    </div>
                  )}

                  {/* 5. 6-MONTHS SUB-OPTIONS */}
                  {timeframeType === '6months' && (
                    <div className="pt-2 border-t flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-gray-600">Select 6-Month Period:</span>
                      <Button
                        variant={sixMonthsFilter === 'last_6_months' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setSixMonthsFilter('last_6_months')}
                        className={cn("text-xs h-7 px-2.5", sixMonthsFilter === 'last_6_months' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        Past 6 Months
                      </Button>
                      <Button
                        variant={sixMonthsFilter === 'H1' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setSixMonthsFilter('H1')}
                        className={cn("text-xs h-7 px-2.5", sixMonthsFilter === 'H1' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        Half 1 (H1: Jan - Jun)
                      </Button>
                      <Button
                        variant={sixMonthsFilter === 'H2' ? "default" : "outline"}
                        size="sm"
                        onClick={() => setSixMonthsFilter('H2')}
                        className={cn("text-xs h-7 px-2.5", sixMonthsFilter === 'H2' ? "bg-indigo-600 text-white" : "bg-white")}
                      >
                        Half 2 (H2: Jul - Dec)
                      </Button>
                    </div>
                  )}

                  {/* 6. ANNUAL SUB-OPTIONS */}
                  {timeframeType === 'annual' && (
                    <div className="pt-2 border-t flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-gray-600">Select Year:</span>
                      {['2026', '2025', '2024', 'all'].map((yr) => (
                        <Button
                          key={yr}
                          variant={annualYearFilter === yr ? "default" : "outline"}
                          size="sm"
                          onClick={() => setAnnualYearFilter(yr)}
                          className={cn("text-xs h-7 px-2.5", annualYearFilter === yr ? "bg-indigo-600 text-white" : "bg-white")}
                        >
                          {yr === 'all' ? 'All Years' : `Year ${yr}`}
                        </Button>
                      ))}
                    </div>
                  )}

                  {/* 7. CUSTOM DATE SELECT FILTERS */}
                  {timeframeType === 'custom' && (
                    <div className="pt-2.5 border-t flex flex-wrap items-center gap-3 bg-white p-3 rounded-md border border-indigo-100">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-gray-700">From Date:</span>
                        <Input
                          type="date"
                          value={customStartDate}
                          onChange={(e) => setCustomStartDate(e.target.value)}
                          className="h-8 text-xs w-36 border-gray-300"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-gray-700">To Date:</span>
                        <Input
                          type="date"
                          value={customEndDate}
                          onChange={(e) => setCustomEndDate(e.target.value)}
                          className="h-8 text-xs w-36 border-gray-300"
                        />
                      </div>

                      {(customStartDate || customEndDate) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setCustomStartDate('');
                            setCustomEndDate('');
                          }}
                          className="h-8 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Clear Dates</span>
                        </Button>
                      )}

                      <span className="text-xs text-gray-500 italic ml-auto">
                        Tasks are filtered between selected start and end dates.
                      </span>
                    </div>
                  )}
                </div>

                {/* Selected Timeframe Summary Stats */}
                <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white border-b">
                  <div className="p-3 bg-gray-50 rounded-lg border text-center">
                    <span className="text-[11px] text-gray-500 font-medium block">Active Timeframe</span>
                    <span className="text-sm font-bold text-gray-900 mt-0.5 block truncate" title={getTimeframeLabel()}>
                      {getTimeframeLabel()}
                    </span>
                  </div>
                  <div className="p-3 bg-green-50/60 rounded-lg border border-green-200 text-center">
                    <span className="text-[11px] text-green-700 font-medium block">Completed in Period</span>
                    <span className="text-sm font-bold text-green-800 mt-0.5 block">
                      {timeframeMetrics.completedCount} tasks ({timeframeMetrics.rate}%)
                    </span>
                  </div>
                  <div className="p-3 bg-blue-50/60 rounded-lg border border-blue-200 text-center">
                    <span className="text-[11px] text-blue-700 font-medium block">In Progress in Period</span>
                    <span className="text-sm font-bold text-blue-800 mt-0.5 block">
                      {timeframeMetrics.inProgressCount} tasks
                    </span>
                  </div>
                  <div className="p-3 bg-purple-50/60 rounded-lg border border-purple-200 text-center">
                    <span className="text-[11px] text-purple-700 font-medium block">Period Est vs Actual</span>
                    <span className="text-sm font-bold text-purple-900 mt-0.5 block">
                      {timeframeMetrics.totalActual.toFixed(1)}h
                      <span className="text-xs text-gray-500 font-normal"> / {timeframeMetrics.totalEst.toFixed(1)}h est</span>
                    </span>
                  </div>
                </div>

                {/* FULL REPORT FORMAT TASK TABLE */}
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-gray-50/90 border-b">
                      <TableRow>
                        <TableHead className="w-12 text-center text-xs font-semibold text-gray-700">#</TableHead>
                        <TableHead className="font-semibold text-xs text-gray-700 min-w-[240px]">Task Title & Key</TableHead>
                        <TableHead className="font-semibold text-xs text-gray-700 w-44">Project</TableHead>
                        <TableHead className="font-semibold text-xs text-gray-700 text-center w-24">Type</TableHead>
                        <TableHead className="font-semibold text-xs text-gray-700 text-center w-28">Status</TableHead>
                        <TableHead className="font-semibold text-xs text-gray-700 text-center w-24">Priority</TableHead>
                        <TableHead className="font-semibold text-xs text-gray-700 text-center w-24">Est. Hr</TableHead>
                        <TableHead className="font-semibold text-xs text-gray-700 text-center w-24">Actual Hr</TableHead>
                        <TableHead className="font-semibold text-xs text-gray-700 text-center w-24">Variance</TableHead>
                        <TableHead className="font-semibold text-xs text-gray-700 text-right w-36">Date</TableHead>
                      </TableRow>
                    </TableHeader>

                    <TableBody className="divide-y divide-gray-100">
                      {displayedTimeframeTasks.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={10} className="text-center py-12 text-gray-500">
                            <Clock className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                            <p className="font-medium text-sm text-gray-700">No tasks found for the selected timeframe</p>
                            <p className="text-xs text-gray-500 mt-1">
                              Try selecting another period (e.g. Monthly, Quarterly, Annual, or All Time).
                            </p>
                          </TableCell>
                        </TableRow>
                      ) : (
                        displayedTimeframeTasks.map((task, idx) => {
                          const estVal = parseHours(task.estimate);
                          const actVal = parseHours(task.actualHours);
                          const varVal = actVal - estVal;

                          const rawDate = task.completedAt || task.startDate || task.createdAt || task.updatedAt;
                          let dateLabel = "—";
                          if (rawDate) {
                            const d = typeof rawDate === 'string' ? parseISO(rawDate) : rawDate;
                            if (isValid(d)) {
                              dateLabel = format(d, 'MMM d, yyyy');
                            }
                          }

                          return (
                            <TableRow key={task.id} className="hover:bg-gray-50/70 transition-colors">
                              {/* Index */}
                              <TableCell className="text-center py-2.5 text-xs text-gray-400 font-medium">
                                {idx + 1}
                              </TableCell>

                              {/* Title & Key */}
                              <TableCell className="py-2.5">
                                <div className="space-y-0.5">
                                  <div className="font-semibold text-xs text-gray-900 line-clamp-2">
                                    {task.title}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
                                    <span className="font-mono font-medium text-indigo-600">{task.externalId || `#${task.id}`}</span>
                                  </div>
                                </div>
                              </TableCell>

                              {/* Project */}
                              <TableCell className="py-2.5">
                                <span className="text-xs font-medium text-gray-700 line-clamp-1" title={task.projectName}>
                                  {task.projectName || '—'}
                                </span>
                              </TableCell>

                              {/* Type Badge */}
                              <TableCell className="text-center py-2.5">
                                <Badge 
                                  variant="outline" 
                                  className={cn(
                                    "text-[10px] font-bold px-2 py-0.5 uppercase",
                                    task.type === 'EPIC' ? 'bg-purple-50 text-purple-700 border-purple-200' :
                                    task.type === 'FEATURE' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                                    task.type === 'STORY' ? 'bg-green-50 text-green-700 border-green-200' :
                                    task.type === 'BUG' ? 'bg-red-50 text-red-700 border-red-200' :
                                    'bg-orange-50 text-orange-700 border-orange-200'
                                  )}
                                >
                                  {task.type}
                                </Badge>
                              </TableCell>

                              {/* Status Badge */}
                              <TableCell className="text-center py-2.5">
                                <Badge 
                                  className={cn(
                                    "text-[11px] font-semibold px-2 py-0.5 shadow-none",
                                    task.status === 'DONE' ? 'bg-green-100 text-green-800 hover:bg-green-100' :
                                    task.status === 'IN_PROGRESS' ? 'bg-blue-100 text-blue-800 hover:bg-blue-100' :
                                    task.status === 'ON_HOLD' ? 'bg-yellow-100 text-yellow-800 hover:bg-yellow-100' :
                                    'bg-gray-100 text-gray-700 hover:bg-gray-100'
                                  )}
                                >
                                  {task.status.replace('_', ' ')}
                                </Badge>
                              </TableCell>

                              {/* Priority */}
                              <TableCell className="text-center py-2.5">
                                <span className={cn(
                                  "text-[11px] font-semibold",
                                  task.priority === 'CRITICAL' ? 'text-red-600 font-bold' :
                                  task.priority === 'HIGH' ? 'text-orange-600' :
                                  task.priority === 'MEDIUM' ? 'text-amber-600' : 'text-gray-500'
                                )}>
                                  {task.priority || 'MEDIUM'}
                                </span>
                              </TableCell>

                              {/* Est Hours */}
                              <TableCell className="text-center py-2.5">
                                <span className="text-xs font-medium text-gray-700 bg-gray-100 px-2 py-0.5 rounded">
                                  {estVal > 0 ? `${estVal.toFixed(1)}h` : '—'}
                                </span>
                              </TableCell>

                              {/* Actual Hours */}
                              <TableCell className="text-center py-2.5">
                                <span className="text-xs font-bold text-gray-900 bg-gray-100 px-2 py-0.5 rounded">
                                  {actVal > 0 ? `${actVal.toFixed(1)}h` : '—'}
                                </span>
                              </TableCell>

                              {/* Variance */}
                              <TableCell className="text-center py-2.5">
                                {estVal === 0 && actVal === 0 ? (
                                  <span className="text-xs text-gray-400">—</span>
                                ) : varVal > 0 ? (
                                  <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                    +{varVal.toFixed(1)}h
                                  </span>
                                ) : varVal < 0 ? (
                                  <span className="text-[11px] font-bold text-green-700 bg-green-50 border border-green-200 px-1.5 py-0.5 rounded">
                                    {varVal.toFixed(1)}h
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-medium text-gray-500">0.0h</span>
                                )}
                              </TableCell>

                              {/* Date */}
                              <TableCell className="text-right py-2.5 text-xs text-gray-500 font-medium">
                                {dateLabel}
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>

                {/* Report Table Footer Summary */}
                <div className="p-4 bg-gray-50 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-600">
                  <div>
                    Showing <strong>{displayedTimeframeTasks.length}</strong> tasks in report format for <strong>{currentSelectedEmployee.name}</strong> ({getTimeframeLabel()}).
                  </div>
                  <div className="flex items-center gap-4 font-semibold text-gray-800">
                    <span>Total Est: <strong className="text-indigo-600">{timeframeMetrics.totalEst.toFixed(1)}h</strong></span>
                    <span>Total Actual: <strong className="text-green-600">{timeframeMetrics.totalActual.toFixed(1)}h</strong></span>
                    <span>Completed: <strong className="text-green-700">{timeframeMetrics.completedCount}</strong></span>
                  </div>
                </div>
              </Card>

            </div>
          )}

          {/* ── MODE 2: FULL TEAM COMPARISON TABLE ───────────────────────────── */}
          {employeeSubView === 'summary' && (
            <div className="space-y-4">
              {/* Quick Metric Stat Widgets */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="shadow-xs border-gray-200">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Active Employees</p>
                      <h3 className="text-2xl font-bold text-gray-900 mt-1">{employeeAnalytics.activeEmployeesCount}</h3>
                      <p className="text-xs text-gray-500 mt-0.5">Assigned work items</p>
                    </div>
                    <div className="w-10 h-10 rounded-full bg-indigo-50 flex items-center justify-center text-indigo-600">
                      <Users className="w-5 h-5" />
                    </div>
                  </CardContent>
                </Card>

                <Card className="shadow-xs border-gray-200">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Completed Tasks</p>
                      <h3 className="text-2xl font-bold text-green-700 mt-1">{employeeAnalytics.totalDone}</h3>
                      <p className="text-xs text-gray-500 mt-0.5">Marked as DONE</p>
                    </div>
                    <div className="w-10 h-10 rounded-full bg-green-50 flex items-center justify-center text-green-600">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                  </CardContent>
                </Card>

                <Card className="shadow-xs border-gray-200">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">In Progress Work</p>
                      <h3 className="text-2xl font-bold text-blue-600 mt-1">{employeeAnalytics.totalInProg}</h3>
                      <p className="text-xs text-gray-500 mt-0.5">Concurrent active tickets</p>
                    </div>
                    <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center text-blue-600">
                      <Timer className="w-5 h-5" />
                    </div>
                  </CardContent>
                </Card>

                <Card className="shadow-xs border-gray-200">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Hours Budget vs Spent</p>
                      <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-2xl font-bold text-gray-900">{employeeAnalytics.totalActual.toFixed(1)}h</span>
                        <span className="text-xs text-gray-500">/ {employeeAnalytics.totalEst.toFixed(1)}h est</span>
                      </div>
                      <p className={cn(
                        "text-xs font-medium mt-0.5",
                        employeeAnalytics.totalActual > employeeAnalytics.totalEst ? "text-amber-600" : "text-green-600"
                      )}>
                        {employeeAnalytics.totalActual > employeeAnalytics.totalEst 
                          ? `+${(employeeAnalytics.totalActual - employeeAnalytics.totalEst).toFixed(1)}h over estimate`
                          : `${(employeeAnalytics.totalEst - employeeAnalytics.totalActual).toFixed(1)}h under budget`}
                      </p>
                    </div>
                    <div className="w-10 h-10 rounded-full bg-purple-50 flex items-center justify-center text-purple-600">
                      <Clock className="w-5 h-5" />
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Table Controls (Search, Filter, Active Toggle) */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-lg border shadow-xs">
                <div className="relative flex-1 max-w-sm">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
                  <Input
                    placeholder="Search employee by name, email, or role..."
                    value={employeeSearch}
                    onChange={(e) => setEmployeeSearch(e.target.value)}
                    className="pl-9 h-9 text-xs"
                  />
                </div>

                <div className="flex items-center gap-3">
                  <Button
                    variant={activeOnly ? "default" : "outline"}
                    size="sm"
                    onClick={() => setActiveOnly(!activeOnly)}
                    className={cn("text-xs h-8", activeOnly ? "bg-indigo-600 hover:bg-indigo-700" : "")}
                  >
                    {activeOnly ? "Showing Active Only" : "Show All Users"}
                  </Button>
                </div>
              </div>

              {/* Full Employee Comparison Table */}
              <Card className="shadow-sm border-gray-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-gray-50/90 border-b">
                      <TableRow>
                        <TableHead 
                          onClick={() => handleSort('name')} 
                          className="cursor-pointer hover:bg-gray-100 font-semibold text-xs text-gray-700 min-w-[200px]"
                        >
                          <div className="flex items-center gap-1.5">
                            <span>Employee / Analyst</span>
                            <ArrowUpDown className="w-3 h-3 text-gray-400" />
                          </div>
                        </TableHead>

                        <TableHead 
                          onClick={() => handleSort('completed')} 
                          className="cursor-pointer hover:bg-gray-100 font-semibold text-xs text-gray-700 text-center w-28"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Complete</span>
                            <ArrowUpDown className="w-3 h-3 text-gray-400" />
                          </div>
                        </TableHead>

                        <TableHead 
                          onClick={() => handleSort('inProgress')} 
                          className="cursor-pointer hover:bg-gray-100 font-semibold text-xs text-gray-700 text-center w-28"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>In Progress</span>
                            <ArrowUpDown className="w-3 h-3 text-gray-400" />
                          </div>
                        </TableHead>

                        <TableHead 
                          onClick={() => handleSort('totalTasks')} 
                          className="cursor-pointer hover:bg-gray-100 font-semibold text-xs text-gray-700 text-center w-24"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Total Tasks</span>
                            <ArrowUpDown className="w-3 h-3 text-gray-400" />
                          </div>
                        </TableHead>

                        <TableHead 
                          onClick={() => handleSort('estHours')} 
                          className="cursor-pointer hover:bg-gray-100 font-semibold text-xs text-gray-700 text-center w-28"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Est. Hr</span>
                            <ArrowUpDown className="w-3 h-3 text-gray-400" />
                          </div>
                        </TableHead>

                        <TableHead 
                          onClick={() => handleSort('actualHours')} 
                          className="cursor-pointer hover:bg-gray-100 font-semibold text-xs text-gray-700 text-center w-28"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>Actual Hr</span>
                            <ArrowUpDown className="w-3 h-3 text-gray-400" />
                          </div>
                        </TableHead>

                        <TableHead className="font-semibold text-xs text-gray-700 text-center w-28">
                          Variance
                        </TableHead>

                        <TableHead 
                          onClick={() => handleSort('progress')} 
                          className="cursor-pointer hover:bg-gray-100 font-semibold text-xs text-gray-700 min-w-[200px]"
                        >
                          <div className="flex items-center gap-1">
                            <span>Progress Report</span>
                            <ArrowUpDown className="w-3 h-3 text-gray-400" />
                          </div>
                        </TableHead>

                        <TableHead className="font-semibold text-xs text-gray-700 text-center w-36">
                          Action
                        </TableHead>
                      </TableRow>
                    </TableHeader>

                    <TableBody className="divide-y divide-gray-100">
                      {displayedEmployees.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={9} className="text-center py-10 text-gray-500 text-sm">
                            No employees found matching current filter or search criteria.
                          </TableCell>
                        </TableRow>
                      ) : (
                        displayedEmployees.map((emp) => {
                          const variance = emp.hoursVariance;

                          return (
                            <TableRow 
                              key={emp.userId} 
                              className="hover:bg-gray-50/70 transition-colors cursor-pointer"
                              onClick={() => {
                                setSelectedEmployeeId(String(emp.userId));
                                setEmployeeSubView('monthly');
                              }}
                            >
                              {/* Employee Info */}
                              <TableCell className="py-3">
                                <div className="flex items-center gap-3">
                                  <Avatar className="h-9 w-9 text-xs font-semibold bg-indigo-100 text-indigo-700 border border-indigo-200">
                                    <AvatarImage src={emp.avatarUrl || ''} />
                                    <AvatarFallback className="bg-indigo-100 text-indigo-800">
                                      {emp.name.substring(0, 2).toUpperCase()}
                                    </AvatarFallback>
                                  </Avatar>
                                  <div>
                                    <div className="font-semibold text-sm text-gray-900 flex items-center gap-2">
                                      <span>{emp.name}</span>
                                      {emp.role === 'ADMIN' && (
                                        <Badge className="bg-purple-100 text-purple-700 hover:bg-purple-100 border-none text-[10px] px-1.5 py-0 font-medium">
                                          Admin
                                        </Badge>
                                      )}
                                      {emp.role === 'SCRUM_MASTER' && (
                                        <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-100 border-none text-[10px] px-1.5 py-0 font-medium">
                                          Scrum Master
                                        </Badge>
                                      )}
                                    </div>
                                    <div className="text-xs text-gray-500">{emp.email}</div>
                                  </div>
                                </div>
                              </TableCell>

                              {/* Complete Count */}
                              <TableCell className="text-center py-3">
                                <span className="inline-flex items-center justify-center min-w-[32px] px-2 py-1 rounded-md text-xs font-bold bg-green-100 text-green-800 border border-green-200">
                                  {emp.completedCount}
                                </span>
                              </TableCell>

                              {/* In Progress Count */}
                              <TableCell className="text-center py-3">
                                <span className="inline-flex items-center justify-center min-w-[32px] px-2 py-1 rounded-md text-xs font-bold bg-blue-100 text-blue-800 border border-blue-200">
                                  {emp.inProgressCount}
                                </span>
                              </TableCell>

                              {/* Total Tasks */}
                              <TableCell className="text-center py-3">
                                <span className="text-sm font-bold text-gray-900">
                                  {emp.totalTasks}
                                </span>
                              </TableCell>

                              {/* Est. Hours */}
                              <TableCell className="text-center py-3">
                                <span className="text-xs font-medium text-gray-700 bg-gray-100 px-2.5 py-1 rounded">
                                  {emp.estHours.toFixed(1)}h
                                </span>
                              </TableCell>

                              {/* Actual Hours */}
                              <TableCell className="text-center py-3">
                                <span className="text-xs font-bold text-gray-900 bg-gray-100 px-2.5 py-1 rounded">
                                  {emp.actualHours.toFixed(1)}h
                                </span>
                              </TableCell>

                              {/* Hours Variance */}
                              <TableCell className="text-center py-3">
                                {emp.estHours === 0 && emp.actualHours === 0 ? (
                                  <span className="text-xs text-gray-400">—</span>
                                ) : variance > 0 ? (
                                  <span className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                                    +{variance.toFixed(1)}h
                                  </span>
                                ) : variance < 0 ? (
                                  <span className="text-xs font-bold text-green-700 bg-green-50 border border-green-200 px-2 py-0.5 rounded">
                                    {variance.toFixed(1)}h
                                  </span>
                                ) : (
                                  <span className="text-xs font-medium text-gray-600 bg-gray-100 px-2 py-0.5 rounded">
                                    0.0h
                                  </span>
                                )}
                              </TableCell>

                              {/* Progress Report */}
                              <TableCell className="py-3">
                                <div className="space-y-1.5">
                                  <div className="flex justify-between text-xs font-medium text-gray-700">
                                    <span>{emp.completedCount} of {emp.totalTasks} tasks</span>
                                    <span className={cn(
                                      emp.progressRate >= 80 ? "text-green-700 font-bold" :
                                      emp.progressRate >= 50 ? "text-blue-700 font-bold" :
                                      emp.progressRate > 0 ? "text-amber-700 font-bold" : "text-gray-500"
                                    )}>
                                      {emp.progressRate}%
                                    </span>
                                  </div>
                                  <Progress value={emp.progressRate} className="h-2 bg-gray-100" />
                                </div>
                              </TableCell>

                              {/* View Monthly Report Action */}
                              <TableCell className="text-center py-3">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedEmployeeId(String(emp.userId));
                                    setEmployeeSubView('monthly');
                                  }}
                                  className="text-xs h-7 text-indigo-700 border-indigo-200 hover:bg-indigo-50 font-medium"
                                >
                                  <span>View Report</span>
                                  <ArrowRight className="w-3 h-3 ml-1" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
              </Card>
            </div>
          )}

        </TabsContent>

        {/* ── TRENDS TAB ─────────────────────────────────────────────── */}
        <TabsContent value="trends" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-base font-semibold">Weekly Completion Trend</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={analytics.weeklyTrend}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="week" label={{ value: 'Week', position: 'insideBottomRight', offset: -5 }} />
                      <YAxis label={{ value: 'Items Count', angle: -90, position: 'insideLeft' }} />
                      <Tooltip />
                      <Legend />
                      <Area
                        type="monotone"
                        dataKey="completed"
                        stackId="1"
                        stroke="#10b981"
                        fill="#10b981"
                        name="Completed"
                      />
                      <Area
                        type="monotone"
                        dataKey="created"
                        stackId="2"
                        stroke="#3b82f6"
                        fill="#3b82f6"
                        name="Created"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-base font-semibold">Team Velocity</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.velocity}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="week" label={{ value: 'Week', position: 'insideBottomRight', offset: -5 }} />
                      <YAxis label={{ value: 'Items Completed', angle: -90, position: 'insideLeft' }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="velocity" fill="#8b5cf6" name="Items Completed" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ── DISTRIBUTION TAB ───────────────────────────────────────── */}
        <TabsContent value="distribution" className="space-y-6">
          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-base font-semibold">Priority Distribution</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.priorityDistribution}
                      cx="50%"
                      cy="50%"
                      outerRadius={100}
                      fill="#8884d8"
                      dataKey="value"
                      label={({ name, value, percent }) => 
                        value > 0 ? `${name}: ${value} (${(percent * 100).toFixed(0)}%)` : ''
                      }
                    >
                      {analytics.priorityDistribution.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ── AI EMPLOYEE REPORT MODAL DIALOG ──────────────────────────── */}
      <Dialog open={isAiModalOpen} onOpenChange={setIsAiModalOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader className="border-b pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600 via-indigo-600 to-blue-600 flex items-center justify-center text-white shadow-md">
                <Sparkles className="w-5 h-5 text-amber-300 fill-amber-300 animate-pulse" />
              </div>
              <div>
                <DialogTitle className="text-xl font-bold text-gray-900 flex items-center gap-2">
                  <span>AI Employee Performance & Workload Report</span>
                  <Badge className="bg-purple-100 text-purple-800 border-none text-xs flex items-center gap-1 font-semibold">
                    <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                    <span>AI Generated</span>
                  </Badge>
                </DialogTitle>
                <DialogDescription className="text-xs text-gray-500 mt-0.5">
                  Scope: <span className="font-semibold text-gray-700">{aiReport.scopeName}</span> • Real-time synthesis of task completions, hours logged & velocity
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-5 py-4">
            {/* Executive Highlights Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-purple-50/60 border border-purple-100 p-3.5 rounded-lg">
                <span className="text-xs font-semibold text-purple-700 flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5" />
                  <span>Completion Rate</span>
                </span>
                <div className="text-2xl font-bold text-purple-900 mt-1">{aiReport.overallRate}%</div>
                <p className="text-[11px] text-purple-700 mt-0.5">{aiReport.totalTasks} total work items tracked</p>
              </div>

              <div className="bg-blue-50/60 border border-blue-100 p-3.5 rounded-lg">
                <span className="text-xs font-semibold text-blue-700 flex items-center gap-1.5">
                  <Timer className="w-3.5 h-3.5" />
                  <span>In Progress Tasks</span>
                </span>
                <div className="text-2xl font-bold text-blue-900 mt-1">{employeeAnalytics.totalInProg}</div>
                <p className="text-[11px] text-blue-700 mt-0.5">Across {employeeAnalytics.activeEmployeesCount} active employees</p>
              </div>

              <div className="bg-green-50/60 border border-green-100 p-3.5 rounded-lg">
                <span className="text-xs font-semibold text-green-700 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Hours Utilization</span>
                </span>
                <div className="text-2xl font-bold text-green-900 mt-1">{employeeAnalytics.totalActual.toFixed(1)}h</div>
                <p className="text-[11px] text-green-700 mt-0.5">vs {employeeAnalytics.totalEst.toFixed(1)}h estimated</p>
              </div>
            </div>

            {/* AI Top Performers */}
            <div className="space-y-2">
              <h4 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-green-600" />
                <span>Top Employee Velocity & Efficiency</span>
              </h4>
              <div className="grid grid-cols-1 gap-2">
                {aiReport.topPerformers.length === 0 ? (
                  <p className="text-xs text-gray-500 italic">No completed tasks recorded yet.</p>
                ) : (
                  aiReport.topPerformers.map(p => (
                    <div key={p.userId} className="p-3 bg-gray-50 rounded-lg border flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Avatar className="h-7 w-7 text-xs bg-green-100 text-green-800">
                          <AvatarFallback>{p.name.substring(0, 2).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div>
                          <div className="text-xs font-bold text-gray-900">{p.name}</div>
                          <div className="text-[11px] text-gray-500">{p.email}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded border border-green-200">
                          {p.completedCount} Completed
                        </span>
                        <span className="text-xs text-gray-600 font-medium">
                          {p.actualHours.toFixed(1)}h logged
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* AI Workload Bottleneck Alerts */}
            {aiReport.overloadedEmployees.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-amber-900 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-amber-600" />
                  <span>Workload Bottlenecks & Overdue Warnings</span>
                </h4>
                <div className="space-y-2">
                  {aiReport.overloadedEmployees.map(e => (
                    <div key={e.userId} className="p-3 bg-amber-50/70 border border-amber-200 rounded-lg flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold text-amber-900">{e.name}</div>
                        <div className="text-[11px] text-amber-800 mt-0.5">
                          {e.inProgressCount} active in-progress tickets • {e.overdueCount > 0 ? `${e.overdueCount} overdue item(s)` : 'High concurrent load'}
                        </div>
                      </div>
                      <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 text-[10px]">
                        Redistribute Load
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Strategic Recommendations */}
            <div className="space-y-2 bg-indigo-50/50 p-4 rounded-lg border border-indigo-100">
              <h4 className="text-sm font-bold text-indigo-900 flex items-center gap-1.5">
                <Lightbulb className="w-4 h-4 text-amber-500 fill-amber-500" />
                <span>AI Actionable Recommendations for Admin / Scrum Master</span>
              </h4>
              <ul className="space-y-1.5 text-xs text-gray-700">
                <li className="flex items-start gap-2">
                  <span className="font-bold text-indigo-600">•</span>
                  <span><strong>Workload Balancing:</strong> Prevent task thrashing by keeping individual in-progress WIP (Work in Progress) limits to 2 concurrent items per analyst.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-indigo-600">•</span>
                  <span><strong>Estimation Review:</strong> Total actual hours ({employeeAnalytics.totalActual.toFixed(1)}h) vs estimated hours ({employeeAnalytics.totalEst.toFixed(1)}h) shows a variance of {Math.abs(employeeAnalytics.totalActual - employeeAnalytics.totalEst).toFixed(1)}h. Re-calibrate estimation baselines during upcoming sprint retrospectives.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-indigo-600">•</span>
                  <span><strong>Daily Hours Compliance:</strong> Ensure all employees enter actual hours before marking tasks as DONE to maintain audit-ready burn-down metrics.</span>
                </li>
              </ul>
            </div>
          </div>

          <DialogFooter className="border-t pt-4 flex flex-col sm:flex-row items-center justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyAiReport}
              className="w-full sm:w-auto flex items-center gap-1.5 text-xs"
            >
              {copiedAiReport ? (
                <>
                  <Check className="w-4 h-4 text-green-600" />
                  <span className="text-green-700 font-semibold">Copied Summary!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Copy Report to Clipboard</span>
                </>
              )}
            </Button>
            <Button
              onClick={() => setIsAiModalOpen(false)}
              className="w-full sm:w-auto bg-gray-900 text-white hover:bg-gray-800 text-xs"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
