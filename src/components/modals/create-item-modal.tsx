import { useState, useEffect, useCallback, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { supabaseCustom as supabase } from "@/lib/supabase-custom";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Combobox } from "@/components/ui/combobox";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage
} from "@/components/ui/form";
import { Project, User, WorkItem } from "@/types/schema";
import { apiRequest } from "@/lib/queryClient";
import { workItemStore, projectMemberStore, teamMemberStore, projectStore, userStore } from "@/lib/local-store";
import { apiGet } from "@/lib/api-config";
import { getCachedUser } from "@/lib/supabase-store";
import { usePermissions } from "@/hooks/use-permissions";
import { getWorkItemDateError } from "@/lib/work-item-date-validation";

// Template types
interface TemplateTask {
  id: number;
  title: string;
  itemOrder: number;
  isActive: boolean;
  estimatedHours?: number;
}

interface DBTemplate {
  id: number;
  name: string;
  tasks: TemplateTask[];
  is_locked: boolean;
}
import { useToast } from "@/hooks/use-toast";

// Function to get user-friendly display names for work item types
const getTypeDisplayName = (type: string): string => {
  switch (type) {
    case 'EPIC':
      return 'Client Details';
    case 'FEATURE':
      return 'Client Requirement';
    case 'STORY':
      return 'Change Request';
    case 'TASK':
      return 'Task';
    case 'BUG':
      return 'Bug';
    default:
      return type.charAt(0) + type.slice(1).toLowerCase();
  }
};

const workItemFormSchema = z.object({
  title: z.string()
    .min(3, { message: "Title must be at least 3 characters" })
    .max(200, { message: "Title cannot exceed 200 characters" }),
  description: z.string().optional(),
  tags: z.string().optional(),
  type: z.string(),
  status: z.string(),
  priority: z.string().optional(),
  projectId: z.union([z.number(), z.string()]),
  parentId: z.union([z.number(), z.string()]).optional().nullable(),
  assigneeId: z.union([z.number(), z.string()]).optional().nullable(),
  estimate: z.string().optional(),
  actualHours: z.string().optional(),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
  // Bug-specific fields
  bugType: z.string().optional(),
  currentBehavior: z.string().optional(),
  expectedBehavior: z.string().optional(),
  referenceUrl: z.string().optional(),
  severity: z.string().optional(),
  // FEATURE-specific fields
  prototypeLink: z.string().optional(),
  attachmentFile: z.instanceof(File).optional().nullable(),
  githubUrl: z.string().optional(),
  autoCreateTemplateTasks: z.boolean().default(true),
}).refine((data) => {
  // Description/Instruction is required for FEATURE, STORY and BUG types
  if (['FEATURE', 'STORY', 'BUG'].includes(data.type)) {
    return data.description && data.description.trim().length > 0;
  }
  return true;
}, {
  message: "Client Requirement Description is required",
  path: ["description"],
}).refine((data) => {
  // PDF is mandatory for Client Requirement (FEATURE)
  if (data.type === 'FEATURE') {
    return data.attachmentFile !== null && data.attachmentFile !== undefined;
  }
  return true;
}, {
  message: "PDF upload is mandatory for Client Requirement",
  path: ["attachmentFile"],
}).refine((data) => {
  // Actual hours is required when status is DONE for leaf items
  if (data.status === 'DONE' && ['TASK', 'BUG'].includes(data.type)) {
    return data.actualHours !== undefined && data.actualHours !== null && data.actualHours.trim().length > 0;
  }
  return true;
}, {
  message: "Actual hours is required when status is DONE",
  path: ["actualHours"],
}).refine((data) => {
  // Estimate is required for all types except EPIC
  if (data.type === 'EPIC') return true;
  return data.estimate && data.estimate.trim().length > 0;
}, {
  message: "Estimated Hours is required",
  path: ["estimate"],
}).refine((data) => {
  // Parent is required for FEATURE, STORY, TASK, BUG (not EPIC)
  // Skip for FEATURE when autoCreateTemplateTasks is on (EPIC will be auto-created)
  if (data.type === 'FEATURE' && data.autoCreateTemplateTasks) return true;
  // Skip for STORY when autoCreateTemplateTasks is on (will auto-attach to a FEATURE)
  if (data.type === 'STORY' && data.autoCreateTemplateTasks) return true;
  // Skip for BUG – will auto-attach to first available STORY if no parent selected
  if (data.type === 'BUG') return true;
  if (['FEATURE', 'STORY', 'TASK'].includes(data.type)) {
    return !!data.parentId && Number(data.parentId) > 0;
  }
  return true;
}, {
  message: "Parent is required for this item type",
  path: ["parentId"],
}).refine((data) => {
  // For BUG type: bugType is required
  if (data.type === 'BUG') {
    return data.bugType && data.bugType.trim().length > 0;
  }
  return true;
}, {
  message: "Bug type is required",
  path: ["bugType"],
}).refine((data) => {
  // For BUG with DEFECT or PROD_INCIDENT: current and expected behavior required
  if (data.type === 'BUG' && ['DEFECT', 'PROD_INCIDENT'].includes(data.bugType || '')) {
    return (data.currentBehavior && data.currentBehavior.trim().length > 0) &&
      (data.expectedBehavior && data.expectedBehavior.trim().length > 0);
  }
  return true;
}, {
  message: "Current and Expected Behavior are required for Defects and Production Incidents",
  path: ["currentBehavior"],
}).refine((data) => {
  // Company Website is required for EPIC (Client Details)
  if (data.type === 'EPIC') {
    return data.githubUrl && data.githubUrl.trim().length > 0;
  }
  return true;
}, {
  message: "Company Website is required",
  path: ["githubUrl"],
});

type WorkItemFormValues = z.infer<typeof workItemFormSchema>;

interface CreateItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  projects: Project[];
  workItems: WorkItem[];
  currentProject?: Project;
  preselectedParent?: WorkItem;
  preselectedType?: string;
}

export function CreateItemModal({
  isOpen,
  onClose,
  onSuccess,
  projects,
  workItems,
  currentProject,
  preselectedParent,
  preselectedType,
}: CreateItemModalProps) {
  const { toast } = useToast();
  const [selectedProjectId, setSelectedProjectId] = useState<number>(currentProject?.id || (projects.length > 0 ? projects[0].id : 0));
  const [selectedAttachmentFile, setSelectedAttachmentFile] = useState<File | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);

  // Load templates from external Supabase DB
  const { data: dbTemplates = [] } = useQuery<DBTemplate[]>({
    queryKey: ['work-item-templates-for-modal'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('work_item_templates')
        .select('id, name, tasks, is_locked')
        .order('name');
      if (error) { console.error('Failed to load templates:', error); return []; }
      return (data || []).map((row: any) => ({
        ...row,
        tasks: Array.isArray(row.tasks) ? row.tasks : [],
      }));
    },
    enabled: isOpen,
  });

  const availableTemplates = dbTemplates;

  // Flatten tasks with templateId for downstream use
  const availableTemplateTasks = useMemo(() => {
    return dbTemplates.flatMap(t =>
      t.tasks.map(task => ({ ...task, templateId: t.id }))
    );
  }, [dbTemplates]);

  // Default to "Requirement Gathering" template when modal opens
  useEffect(() => {
    if (isOpen && selectedTemplateId === null && availableTemplates.length > 0) {
      const reqGathering = availableTemplates.find(t => t.name === "Requirement Gathering");
      if (reqGathering) {
        setSelectedTemplateId(reqGathering.id);
      } else {
        setSelectedTemplateId(availableTemplates[0].id);
      }
    }
  }, [isOpen, availableTemplates.length]);

  const form = useForm<WorkItemFormValues>({
    resolver: zodResolver(workItemFormSchema),
    defaultValues: {
      title: "",
      description: "",
      tags: "",
      type: preselectedType || "FEATURE",
      status: "TODO",
      priority: "MEDIUM",
      projectId: currentProject?.id || (projects.length > 0 ? projects[0].id : 0),
      parentId: preselectedParent?.id || null,
      assigneeId: null,
      estimate: "",
      actualHours: "",
      startDate: null,
      endDate: null,
      bugType: "BUG",
      severity: "LOW",
      currentBehavior: "",
      expectedBehavior: "",
      referenceUrl: "",
      githubUrl: "",
      prototypeLink: "",
      autoCreateTemplateTasks: true,
    },
  });

  const currentUser = getCachedUser();

  const isAdminOrScrum = currentUser && (currentUser.role === 'ADMIN' || currentUser.role === 'SCRUM_MASTER');
  const { hasFeature } = usePermissions();

  const selectedProjectObj = projectStore.all().find(p => p.id === selectedProjectId);
  const teamId = selectedProjectObj?.teamId;

  const projectTeamMembers = useMemo(() => {
    if (!selectedProjectId || !isOpen) return [];
    const directMembers = projectMemberStore.usersForProject(selectedProjectId);
    const teamMembers = teamId ? teamMemberStore.usersForTeam(teamId) : [];

    const allUsers = [...directMembers];
    for (const tu of teamMembers) {
      if (!allUsers.find(u => String(u.id) === String(tu.id))) {
        allUsers.push(tu);
      }
    }
    return allUsers;
  }, [selectedProjectId, teamId, isOpen]);


  const watchedType = form.watch("type");
  const watchedBugType = form.watch("bugType");
  const watchedStatus = form.watch("status");
  const watchedStartDate = form.watch("startDate");
  const watchedEndDate = form.watch("endDate");
  const watchedAutoCreate = form.watch("autoCreateTemplateTasks");

  const assigneeOptions = useMemo(() => {
    // Restrict TASK and BUG assignment to self for non-ADMIN users
    if (['TASK', 'BUG'].includes(watchedType) && currentUser?.role !== 'ADMIN' && currentUser) {
      return [{ value: currentUser.id.toString(), label: currentUser.email }];
    }
    const userList = currentUser?.role === 'ADMIN' ? userStore.all() : projectTeamMembers;
    return [
      { value: "unassigned", label: "Unassigned" },
      ...userList.map(u => ({
        value: u.id.toString(),
        label: u.email || u.fullName || u.username
      }))
    ];
  }, [watchedType, currentUser, projectTeamMembers]);

  // Compute the sum of template task hours for auto-create mode
  const selectedTemplateTotalHours = selectedTemplateId
    ? availableTemplateTasks
      .filter(t => t.templateId === selectedTemplateId && t.isActive)
      .reduce((sum, t) => sum + (t.estimatedHours || 0), 0)
    : 0;

  // Auto-set estimate from template hours when auto-create is on
  useEffect(() => {
    if (watchedAutoCreate && selectedTemplateId && (watchedType === 'FEATURE' || watchedType === 'STORY')) {
      if (selectedTemplateTotalHours > 0) {
        form.setValue("estimate", selectedTemplateTotalHours.toString());
      }
    }
  }, [watchedAutoCreate, selectedTemplateId, selectedTemplateTotalHours, watchedType, form]);

  // Calculate working days (Mon-Fri) between two dates
  const calculateWorkingHours = useCallback((start: string | null | undefined, end: string | null | undefined): string => {
    if (!start || !end) return "";
    const startDate = new Date(start);
    const endDate = new Date(end);
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime()) || endDate < startDate) return "";
    let workingDays = 0;
    const current = new Date(startDate);
    while (current <= endDate) {
      const day = current.getDay();
      if (day !== 0 && day !== 6) workingDays++;
      current.setDate(current.getDate() + 1);
    }
    return (workingDays * 9).toString();
  }, []);

  // Auto-calculate estimated hours for FEATURE and STORY when dates change (only when NOT auto-creating)
  useEffect(() => {
    if ((watchedType === 'FEATURE' || watchedType === 'STORY') && !watchedAutoCreate && watchedStartDate && watchedEndDate) {
      const hours = calculateWorkingHours(watchedStartDate, watchedEndDate);
      if (hours) form.setValue("estimate", hours);
    }
  }, [watchedStartDate, watchedEndDate, watchedType, watchedAutoCreate, calculateWorkingHours, form]);

  useEffect(() => {
    if (isOpen) {
      if (preselectedType) {
        form.setValue("type", preselectedType);
      }
      if (preselectedParent) {
        form.setValue("parentId", preselectedParent.id);
      }
    }
  }, [preselectedType, preselectedParent, form, isOpen]);

  useEffect(() => {
    if (currentUser && isOpen) {
      const currentAssignee = form.getValues("assigneeId");
      // Always set if not set, OR if it's a TASK/BUG and currently not set to currentUser for non-admins
      if (!currentAssignee || (['TASK', 'BUG'].includes(watchedType) && currentUser.role !== 'ADMIN' && currentAssignee !== currentUser.id)) {
        form.setValue("assigneeId", currentUser.id);
      }
    }
  }, [currentUser, isOpen, form, watchedType]);

  // Auto-populate EPIC (Client Details) fields from the selected project's client info
  const selectedProject = projects.find(p => p.id === selectedProjectId);
  const hasProjectClientData = !!(selectedProject?.clientCompanyName || selectedProject?.clientIndustry || selectedProject?.clientWebsite || selectedProject?.clientContactName || selectedProject?.clientContactEmail || selectedProject?.clientContactPhone);

  useEffect(() => {
    if (isOpen && watchedType === 'EPIC' && selectedProject) {
      if (selectedProject.clientCompanyName) form.setValue("title", selectedProject.clientCompanyName);
      if (selectedProject.clientIndustry) form.setValue("tags", selectedProject.clientIndustry);
      if (selectedProject.clientWebsite) form.setValue("githubUrl", selectedProject.clientWebsite);
      if (selectedProject.clientContactName) form.setValue("currentBehavior", selectedProject.clientContactName);
      if (selectedProject.clientContactEmail) form.setValue("expectedBehavior", selectedProject.clientContactEmail);
      if (selectedProject.clientContactPhone) form.setValue("referenceUrl", selectedProject.clientContactPhone);
    }
  }, [isOpen, watchedType, selectedProject?.id]);

  const onSubmit = async (data: WorkItemFormValues) => {
    try {
      const todayStr = (() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      })();
      // For TASK/BUG: auto-stamp scheduled start date to today (field hidden in UI)
      const autoStart = ['TASK', 'BUG'].includes(data.type) ? todayStr : (data.startDate || null);
      const autoEnd = ['TASK', 'BUG'].includes(data.type) ? null : (data.endDate || null);
      const submitData: any = {
        ...data,
        parentId: data.parentId || null,
        assigneeId: data.assigneeId || null,
        estimate: data.estimate || null,
        actualHours: data.actualHours || null,
        startDate: autoStart,
        endDate: autoEnd,
        githubUrl: data.githubUrl || null,
        referenceUrl: data.referenceUrl || null,
        prototypeLink: data.prototypeLink || null,
        autoCreateTemplateTasks: data.autoCreateTemplateTasks,
      };

      const selectedParent = submitData.parentId
        ? workItems.find(item => Number(item.id) === Number(submitData.parentId)) ||
          (preselectedParent?.id === Number(submitData.parentId) ? preselectedParent : undefined)
        : undefined;
      const dateError = getWorkItemDateError(submitData.startDate, submitData.endDate, selectedParent);
      if (dateError) {
        toast({ title: "Invalid schedule", description: dateError, variant: "destructive" });
        return;
      }

      if (selectedAttachmentFile) {
        const base64String = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(selectedAttachmentFile);
        });
        if (data.type === 'FEATURE') {
          submitData.pdfUploadBlob = base64String;
          submitData.pdfUploadPath = `pdf_${new Date().getTime()}_${selectedAttachmentFile.name}`;
        } else {
          submitData.screenshotBlob = base64String;
          submitData.screenshotPath = `attachment_${new Date().getTime()}_${selectedAttachmentFile.name}`;
        }
      }

      // ── FEATURE automation chain ──────────────────────────────────────
      const creatorId = currentUser?.id || null;

      if (data.type === 'FEATURE' && data.autoCreateTemplateTasks && selectedTemplateId) {
        const projectName = selectedProject?.name || "Project";

        // 1. Auto-create EPIC (Client Details) if no parent selected
        let epicId = data.parentId;
        if (!epicId) {
          const existingEpics = workItems.filter(
            w => w.type === 'EPIC' && w.projectId === selectedProjectId
          );
          if (existingEpics.length > 0) {
            epicId = existingEpics[0].id;
          } else {
            const epic = await workItemStore.saveAsync({
              title: projectName,
              type: 'EPIC',
              projectId: selectedProjectId,
              status: 'TODO',
              priority: 'MEDIUM',
              tags: selectedProject?.clientIndustry || null,
              githubUrl: selectedProject?.clientWebsite || null,
              currentBehavior: selectedProject?.clientContactName || null,
              expectedBehavior: selectedProject?.clientContactEmail || null,
              referenceUrl: selectedProject?.clientContactPhone || null,
            });
            epicId = epic.id;
          }
        }

        // 2. Create the FEATURE (Client Requirement) under the EPIC
        submitData.parentId = epicId;
        submitData.assigneeId = creatorId;
        const epicParent = workItems.find(w => Number(w.id) === Number(epicId));
        const featureDateError = getWorkItemDateError(submitData.startDate, submitData.endDate, epicParent);
        if (featureDateError) {
          toast({ title: "Invalid schedule", description: featureDateError, variant: "destructive" });
          return;
        }
        const feature = await workItemStore.saveAsync(submitData);

        // 3. Auto-create STORY "Initial Requirement Gathering" under the FEATURE
        const story = await workItemStore.saveAsync({
          title: "Initial Requirement Gathering",
          type: 'STORY',
          projectId: selectedProjectId,
          status: 'TODO',
          priority: 'MEDIUM',
          parentId: feature.id,
          assigneeId: creatorId,
          description: `Requirement gathering tasks for "${data.title}"`,
        });

        // 4. Auto-create TASKs from selected template under the STORY
        const templateTasks = availableTemplateTasks
          .filter(t => t.templateId === selectedTemplateId && t.isActive)
          .sort((a, b) => (a.itemOrder || 0) - (b.itemOrder || 0));

        for (const tTask of templateTasks) {
          await workItemStore.saveAsync({
            title: tTask.title,
            type: 'TASK',
            projectId: selectedProjectId,
            status: 'TODO',
            priority: 'MEDIUM',
            parentId: story.id,
            assigneeId: creatorId,
            estimate: tTask.estimatedHours ? tTask.estimatedHours.toString() : undefined,
          });
        }

        const featureTaskCount = templateTasks.length;
        toast({
          title: "Automation Complete",
          description: `Created: Epic → Client Requirement → Story "Initial Requirement Gathering" → ${featureTaskCount} task${featureTaskCount !== 1 ? 's' : ''} from template.`,
        });
      } else if (data.type === 'STORY' && data.autoCreateTemplateTasks && selectedTemplateId) {
        // STORY (Change Request) automation: create STORY then auto-create TASKs from template
        const creatorId = currentUser?.id || null;
        submitData.assigneeId = creatorId;

        // Auto-attach to a parent FEATURE if none selected
        if (!submitData.parentId) {
          const projectFeatures = workItems.filter(w => w.type === 'FEATURE' && w.projectId === submitData.projectId);
          if (projectFeatures.length > 0) {
            submitData.parentId = projectFeatures[0].id;
          }
        }

        const featureParent = workItems.find(w => Number(w.id) === Number(submitData.parentId));
        const storyDateError = getWorkItemDateError(submitData.startDate, submitData.endDate, featureParent);
        if (storyDateError) {
          toast({ title: "Invalid schedule", description: storyDateError, variant: "destructive" });
          return;
        }

        const story = await workItemStore.saveAsync(submitData);

        const templateTasks = availableTemplateTasks
          .filter(t => t.templateId === selectedTemplateId && t.isActive)
          .sort((a, b) => (a.itemOrder || 0) - (b.itemOrder || 0));

        for (const tTask of templateTasks) {
          await workItemStore.saveAsync({
            title: tTask.title,
            type: 'TASK',
            status: 'TODO',
            priority: 'MEDIUM',
            parentId: story.id,
            projectId: submitData.projectId,
            assigneeId: creatorId,
            estimate: tTask.estimatedHours ? tTask.estimatedHours.toString() : undefined,
          });
        }

        const storyTaskCount = templateTasks.length;
        toast({
          title: "Automation Complete",
          description: `Created: Change Request "${data.title}" → ${storyTaskCount} task${storyTaskCount !== 1 ? 's' : ''} from template.`,
        });
      } else if (data.type === 'BUG') {
        // BUG: auto-attach to story or feature or epic if none selected
        if (!submitData.parentId) {
          const projectStories = workItems.filter(w => w.type === 'STORY' && w.projectId === submitData.projectId);
          if (projectStories.length > 0) {
            submitData.parentId = projectStories[0].id;
          } else {
            const projectFeatures = workItems.filter(w => w.type === 'FEATURE' && w.projectId === submitData.projectId);
            if (projectFeatures.length > 0) {
              submitData.parentId = projectFeatures[0].id;
            } else {
              const projectEpics = workItems.filter(w => w.type === 'EPIC' && w.projectId === submitData.projectId);
              if (projectEpics.length > 0) {
                submitData.parentId = projectEpics[0].id;
              } else {
                toast({ title: "Error", description: "No parent item found. Please create a Client Requirement or Change Request first.", variant: "destructive" });
                return;
              }
            }
          }
        }
        workItemStore.save(submitData);
        toast({ title: "Bug created", description: `Bug "${data.title}" created successfully.` });
      } else {
        // Normal single item creation
        await workItemStore.saveAsync(submitData);
        toast({ title: "Item created", description: "Created successfully." });
      }

      form.reset();
      setSelectedAttachmentFile(null);
      setSelectedTemplateId(null);
      onClose();
      // Use microtask to ensure the modal is fully closed before refreshing UI
      await Promise.resolve();
      onSuccess();
      // Schedule a second refresh to catch any async DB responses
      setTimeout(() => onSuccess(), 300);
    } catch (e) {
      toast({ title: "Error", description: "Could not create item.", variant: "destructive" });
    }
  };

  const getValidParents = () => {
    if (!workItems) return [];
    return workItems.filter(item => {
      if (watchedType === 'FEATURE') return item.type === 'EPIC';
      if (watchedType === 'STORY') return item.type === 'FEATURE' || item.type === 'EPIC';
      if (['TASK', 'BUG'].includes(watchedType)) return item.type === 'STORY' || item.type === 'FEATURE' || item.type === 'EPIC';
      return false;
    }).filter(item => item.projectId === selectedProjectId);
  };

  const getParentLabel = () => {
    if (watchedType === 'FEATURE') return 'Client Details (Epic)';
    if (watchedType === 'STORY') return 'Client Requirement (Feature / Epic)';
    if (['TASK', 'BUG'].includes(watchedType)) return 'Parent Item (Story / Feature / Epic)';
    return 'Parent';
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[900px] p-0 overflow-hidden">
        <DialogHeader className="p-6 pb-0">
          <DialogTitle className="text-lg font-semibold">Create New Work Item</DialogTitle>
        </DialogHeader>

        <ScrollArea className="max-h-[80vh] px-6 py-4">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit, (errors) => {
              console.error("[create-item] validation errors", errors);
              const firstKey = Object.keys(errors)[0];
              const firstMsg = firstKey ? (errors as any)[firstKey]?.message : "Please review the form";
              toast({
                title: "Cannot create work item",
                description: `${firstKey ? firstKey + ": " : ""}${String(firstMsg || "Please review the form for missing fields")}`,
                variant: "destructive",
              });
            })} className="space-y-4 pb-4">

              {/* Item Type Selection */}
              <FormField
                control={form.control}
                name="type"
                render={({ field }) => (
                  <FormItem className="space-y-2">
                    <FormLabel className="font-semibold">Select Item Type</FormLabel>
                    <FormControl>
                      <RadioGroup
                        onValueChange={field.onChange}
                        value={field.value}
                        className="grid grid-cols-2 md:grid-cols-5 gap-3"
                      >
                        {['EPIC', 'FEATURE', 'STORY', 'TASK', 'BUG'].map((type) => {
                          // Only ADMIN and SCRUM_MASTER can create EPIC and FEATURE
                          const isAdminOrScrum = currentUser?.role === 'ADMIN' || currentUser?.role === 'SCRUM_MASTER';
                          if (['EPIC', 'FEATURE'].includes(type) && !isAdminOrScrum) {
                            return null;
                          }
                          return (
                            <div key={type} className="flex items-center space-x-2 border rounded-md p-2 hover:bg-neutral-50 cursor-pointer">
                              <RadioGroupItem value={type} id={`type-${type}`} />
                              <Label htmlFor={`type-${type}`} className="text-sm font-medium cursor-pointer flex-1">
                                {getTypeDisplayName(type)}
                              </Label>
                            </div>
                          );
                        })}
                      </RadioGroup>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Project field - always shown, topmost */}
              <FormField
                control={form.control}
                name="projectId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Project</FormLabel>
                    <FormControl>
                      <Combobox
                        options={projects.map(p => ({ value: p.id.toString(), label: p.name }))}
                        value={selectedProjectId.toString()}
                        onValueChange={v => {
                          const id = parseInt(v); setSelectedProjectId(id); field.onChange(id); form.setValue("parentId", null);
                        }}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />

              {/* Title / Client Company Name */}
              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{watchedType === 'EPIC' ? 'Client / Company Name' : 'Title'} <span className="text-destructive">*</span></FormLabel>
                    <FormControl>
                      <Input {...field} placeholder={watchedType === 'EPIC' ? "Enter client or company name" : "Enter work item title"} maxLength={200} className="py-2" disabled={watchedType === 'EPIC' && !!selectedProject?.clientCompanyName} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* EPIC / Client Details specific block */}
              {watchedType === 'EPIC' && (
                <div className="space-y-6">
                  {hasProjectClientData && (
                    <p className="text-xs text-muted-foreground bg-muted/50 p-2 rounded">
                      Fields pre-filled from project client details are non-editable.
                    </p>
                  )}
                  {/* Core Client Information */}
                  <div className="space-y-4 p-4 bg-primary/5 rounded-lg border border-primary/20">
                    <h3 className="font-semibold text-sm text-primary">Core Client Information</h3>
                    <FormField
                      control={form.control}
                      name="tags"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Industry / Sector</FormLabel>
                          <FormControl>
                            <Input {...field} placeholder="e.g., Healthcare, Finance, E-commerce" value={field.value || ""} disabled={!!selectedProject?.clientIndustry} />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="githubUrl"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Company Website <span className="text-destructive">*</span></FormLabel>
                          <FormControl>
                            <Input {...field} type="url" placeholder="https://www.example.com" value={field.value || ""} disabled={!!selectedProject?.clientWebsite} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  {/* Contact Information */}
                  <div className="space-y-4 p-4 bg-accent/30 rounded-lg border border-accent">
                    <h3 className="font-semibold text-sm text-accent-foreground">Contact Information</h3>
                    <FormField
                      control={form.control}
                      name="currentBehavior"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Primary Contact Name</FormLabel>
                          <FormControl>
                            <Input {...field} placeholder="Name of the main point of contact" value={field.value || ""} disabled={!!selectedProject?.clientContactName} />
                          </FormControl>
                          <p className="text-xs text-muted-foreground">The main person you speak to at the company</p>
                        </FormItem>
                      )}
                    />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="expectedBehavior"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Contact Email</FormLabel>
                            <FormControl>
                              <Input {...field} type="email" placeholder="client@example.com" value={field.value || ""} disabled={!!selectedProject?.clientContactEmail} />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="referenceUrl"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Contact Phone Number</FormLabel>
                            <FormControl>
                              <Input {...field} type="tel" placeholder="+1 (555) 000-0000" value={field.value || ""} disabled={!!selectedProject?.clientContactPhone} />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                    </div>
                  </div>

                  {/* Relationship Management */}
                  <div className="space-y-4 p-4 bg-secondary/30 rounded-lg border border-secondary">
                    <h3 className="font-semibold text-sm text-secondary-foreground">Relationship Management</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="assigneeId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Account Manager</FormLabel>
                            <FormControl>
                              <Combobox
                                options={assigneeOptions}
                                value={field.value?.toString() || "unassigned"}
                                onValueChange={v => field.onChange(v === "unassigned" ? null : v)}
                              />
                            </FormControl>
                            <p className="text-xs text-muted-foreground">Internal team member responsible for this client</p>
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="status"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Client Status <span className="text-destructive">*</span></FormLabel>
                            <Select value={field.value} onValueChange={field.onChange}>
                              <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                              <SelectContent>
                                <SelectItem value="TODO">Lead</SelectItem>
                                <SelectItem value="IN_PROGRESS">Onboarding</SelectItem>
                                <SelectItem value="ON_HOLD">Active</SelectItem>
                                <SelectItem value="DONE">Inactive / Churned</SelectItem>
                              </SelectContent>
                            </Select>
                          </FormItem>
                        )}
                      />
                    </div>
                    <FormField
                      control={form.control}
                      name="description"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Client Description / Notes</FormLabel>
                          <FormControl>
                            <Textarea {...field} placeholder="Background information, special requirements, relationship history..." value={field.value || ""} rows={4} />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                  </div>
                </div>
              )}

              {/* Description - shown for non-TASK, non-BUG, non-FEATURE, non-EPIC */}
              {!['TASK', 'BUG', 'FEATURE', 'EPIC'].includes(watchedType) && (
                <>
                  {/* Parent FEATURE selector for STORY */}
                  {watchedType === 'STORY' && (() => {
                    const parentFeatures = workItems.filter(w => w.type === 'FEATURE' && w.projectId === selectedProjectId);
                    return parentFeatures.length > 0 ? (
                      <FormField
                        control={form.control}
                        name="parentId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Client Requirement (Parent)</FormLabel>
                            <FormControl>
                              <Combobox
                                options={parentFeatures.map(f => ({ value: f.id.toString(), label: f.title }))}
                                value={field.value?.toString() || ""}
                                onValueChange={v => field.onChange(v ? parseInt(v) : null)}
                                placeholder="Auto-select first available..."
                              />
                            </FormControl>
                            <p className="text-xs text-muted-foreground">Leave empty to auto-attach to the first Client Requirement</p>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    ) : null;
                  })()}
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {watchedType === 'STORY' ? 'Requirement Points' : 'Description'}
                          {watchedType === 'STORY' && <span className="text-destructive"> *</span>}
                        </FormLabel>
                        <FormControl>
                          <Textarea
                            {...field}
                            placeholder={watchedType === 'STORY' ? "Enter requirement points" : "Enter description"}
                            value={field.value || ""}
                            rows={2}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {watchedType === 'STORY' && (
                    <FormField
                      control={form.control}
                      name="autoCreateTemplateTasks"
                      render={({ field }) => (
                        <FormItem className="rounded-md border p-4 bg-background shadow-sm space-y-3">
                          <div className="flex flex-row items-start space-x-3 space-y-0">
                            <FormControl>
                              <Checkbox
                                checked={field.value}
                                onCheckedChange={field.onChange}
                              />
                            </FormControl>
                            <div className="space-y-1 leading-none">
                              <FormLabel className="font-semibold text-orange-900 cursor-pointer">
                                Auto-create Template Tasks
                              </FormLabel>
                              <p className="text-xs text-muted-foreground">
                                Automatically create tasks from the selected template for this change request.
                              </p>
                            </div>
                          </div>
                          {field.value && (
                            <div className="pl-7 space-y-2">
                              <Label className="text-sm font-medium">Select Template</Label>
                              <Select
                                value={selectedTemplateId?.toString() || ""}
                                onValueChange={(v) => setSelectedTemplateId(parseInt(v))}
                              >
                                <SelectTrigger className="h-9 text-sm">
                                  <SelectValue placeholder="Choose a template..." />
                                </SelectTrigger>
                                <SelectContent>
                                  {availableTemplates.map((tpl) => (
                                    <SelectItem key={tpl.id} value={tpl.id.toString()}>
                                      {tpl.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              {selectedTemplateId && (
                                <div className="space-y-1 mt-2">
                                  <p className="text-xs text-muted-foreground font-medium">Tasks that will be created:</p>
                                  <ul className="text-xs text-muted-foreground space-y-0.5 list-disc list-inside">
                                    {availableTemplateTasks
                                      .filter(t => t.templateId === selectedTemplateId && t.isActive)
                                      .map(t => (
                                        <li key={t.id}>{t.title} {t.estimatedHours ? <span className="text-muted-foreground/70">({t.estimatedHours}h)</span> : null}</li>
                                      ))}
                                  </ul>
                                  {availableTemplateTasks.filter(t => t.templateId === selectedTemplateId && t.isActive).length === 0 && (
                                    <p className="text-xs text-muted-foreground italic">No active tasks in this template.</p>
                                  )}
                                </div>
                              )}
                              {availableTemplates.length === 0 && (
                                <p className="text-xs text-muted-foreground italic">No templates available. Create templates in Template Settings.</p>
                              )}
                            </div>
                          )}
                        </FormItem>
                      )}
                    />
                  )}
                </>
              )}

              {/* FEATURE specific block */}
              {watchedType === 'FEATURE' && (
                <div className="space-y-4 p-4 bg-orange-50/30 rounded-lg border border-orange-100">
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Client Requirement Description <span className="text-destructive">*</span></FormLabel>
                        <FormControl>
                          <Textarea {...field} placeholder="Enter requirement details" value={field.value || ""} rows={2} className="bg-background" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="space-y-2">
                    <FormLabel className="font-semibold text-orange-900">Requirement Document (PDF) <span className="text-destructive">*</span></FormLabel>
                    <div
                      className="border-2 border-dashed border-orange-200 rounded-lg p-4 text-center hover:border-orange-400 cursor-pointer bg-background transition-colors"
                      onClick={() => document.getElementById('pdf-upload')?.click()}
                    >
                      <input id="pdf-upload" type="file" accept="application/pdf" className="hidden" onChange={e => {
                        const file = e.target.files?.[0];
                        if (file) { setSelectedAttachmentFile(file); form.setValue('attachmentFile', file); }
                      }} />
                      {selectedAttachmentFile ? (
                        <div className="flex flex-col items-center gap-1">
                          <span className="text-green-600 font-bold">✓ Selected:</span>
                          <span className="text-sm">{selectedAttachmentFile.name}</span>
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">Click to upload mandatory requirement PDF</p>
                      )}
                    </div>
                    <FormMessage>{form.formState.errors.attachmentFile?.message}</FormMessage>
                  </div>
                  <FormField
                    control={form.control}
                    name="prototypeLink"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="font-semibold text-orange-900">GitHub / Prototype Link (Optional)</FormLabel>
                        <FormControl><Input {...field} placeholder="https://..." value={field.value || ""} className="bg-background" /></FormControl>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="autoCreateTemplateTasks"
                    render={({ field }) => (
                      <FormItem className="rounded-md border p-4 bg-background shadow-sm space-y-3">
                        <div className="flex flex-row items-start space-x-3 space-y-0">
                          <FormControl>
                            <Checkbox
                              checked={field.value}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                          <div className="space-y-1 leading-none">
                            <FormLabel className="font-semibold text-orange-900 cursor-pointer">
                              Auto-create Template Tasks
                            </FormLabel>
                            <p className="text-xs text-muted-foreground">
                              Automatically create tasks from the selected template for this requirement.
                            </p>
                          </div>
                        </div>
                        {field.value && (
                          <div className="pl-7 space-y-2">
                            <Label className="text-sm font-medium">Select Template</Label>
                            <Select
                              value={selectedTemplateId?.toString() || ""}
                              onValueChange={(v) => setSelectedTemplateId(parseInt(v))}
                            >
                              <SelectTrigger className="h-9 text-sm">
                                <SelectValue placeholder="Choose a template..." />
                              </SelectTrigger>
                              <SelectContent>
                                {availableTemplates.map((tpl) => (
                                  <SelectItem key={tpl.id} value={tpl.id.toString()}>
                                    {tpl.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {selectedTemplateId && (
                              <div className="space-y-1 mt-2">
                                <p className="text-xs text-muted-foreground font-medium">Tasks that will be created:</p>
                                <ul className="text-xs text-muted-foreground space-y-0.5 list-disc list-inside">
                                  {availableTemplateTasks
                                    .filter(t => t.templateId === selectedTemplateId && t.isActive)
                                    .map(t => (
                                      <li key={t.id}>{t.title} {t.estimatedHours ? <span className="text-muted-foreground/70">({t.estimatedHours}h)</span> : null}</li>
                                    ))}
                                </ul>
                                {availableTemplateTasks.filter(t => t.templateId === selectedTemplateId && t.isActive).length === 0 && (
                                  <p className="text-xs text-muted-foreground italic">No active tasks in this template.</p>
                                )}
                              </div>
                            )}
                            {availableTemplates.length === 0 && (
                              <p className="text-xs text-muted-foreground italic">No templates available. Create templates in Template Settings.</p>
                            )}
                          </div>
                        )}
                      </FormItem>
                    )}
                  />
                </div>
              )}

              {/* TASK specific block: Parent Change Request (Story) selector */}
              {watchedType === 'TASK' && (() => {
                const parentStories = workItems.filter(w => w.type === 'STORY' && w.projectId === selectedProjectId);
                const fallbackParents = parentStories.length > 0
                  ? parentStories
                  : workItems.filter(w => ['FEATURE', 'EPIC'].includes(w.type) && w.projectId === selectedProjectId);
                return fallbackParents.length > 0 ? (
                  <FormField
                    control={form.control}
                    name="parentId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">
                          {parentStories.length > 0 ? 'Change Request / Story (Parent)' : 'Parent Item'}{' '}
                          <span className="text-destructive">*</span>
                        </FormLabel>
                        <FormControl>
                          <Combobox
                            options={fallbackParents.map(s => ({ value: s.id.toString(), label: s.title }))}
                            value={field.value?.toString() || ""}
                            onValueChange={v => field.onChange(v ? parseInt(v) : null)}
                            placeholder="Select parent Story..."
                          />
                        </FormControl>
                        <p className="text-xs text-muted-foreground">Task will be nested under this parent</p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : (
                  <p className="text-sm text-destructive font-medium p-2 bg-destructive/10 rounded">
                    No Stories found. Please create a Story first before adding a Task.
                  </p>
                );
              })()}

              {/* BUG specific block */}
              {watchedType === 'BUG' && (
                <div className="space-y-4 bg-blue-50 p-4 rounded border border-blue-200">
                  {/* Parent Change Request selector - mandatory for bugs */}
                  {(() => {
                    const parentStories = workItems.filter(w => w.type === 'STORY' && w.projectId === selectedProjectId);
                    return parentStories.length > 0 ? (
                      <FormField
                        control={form.control}
                        name="parentId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-sm">Change Request (Parent) <span className="text-destructive">*</span></FormLabel>
                            <FormControl>
                              <Combobox
                                options={parentStories.map(s => ({ value: s.id.toString(), label: s.title }))}
                                value={field.value?.toString() || ""}
                                onValueChange={v => field.onChange(v ? parseInt(v) : null)}
                                placeholder="Select a Change Request..."
                              />
                            </FormControl>
                            <p className="text-xs text-muted-foreground">Bug will be created under this Change Request</p>
                          </FormItem>
                        )}
                      />
                    ) : (
                      <p className="text-sm text-destructive font-medium p-2 bg-destructive/10 rounded">
                        No Change Requests found. Please create a Change Request first before reporting a bug.
                      </p>
                    );
                  })()}
                  <div className="grid grid-cols-3 gap-4">
                    <FormField
                      control={form.control}
                      name="bugType"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-sm">Bug Type <span className="text-red-500">*</span></FormLabel>
                          <Select value={field.value || "BUG"} onValueChange={field.onChange}>
                            <FormControl><SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger></FormControl>
                            <SelectContent>
                              <SelectItem value="BUG">Bug</SelectItem>
                              <SelectItem value="DEFECT">Defect</SelectItem>
                              <SelectItem value="PROD_INCIDENT">Prod Incident</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="priority"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-sm">Priority <span className="text-red-500">*</span></FormLabel>
                          <Select value={field.value || "MEDIUM"} onValueChange={field.onChange}>
                            <FormControl><SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger></FormControl>
                            <SelectContent>
                              <SelectItem value="LOW">Low</SelectItem>
                              <SelectItem value="MEDIUM">Medium</SelectItem>
                              <SelectItem value="HIGH">High</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="severity"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-sm">Severity <span className="text-red-500">*</span></FormLabel>
                          <Select value={field.value || "LOW"} onValueChange={field.onChange}>
                            <FormControl><SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger></FormControl>
                            <SelectContent>
                              <SelectItem value="LOW">Low</SelectItem>
                              <SelectItem value="MEDIUM">Medium</SelectItem>
                              <SelectItem value="HIGH">High</SelectItem>
                              <SelectItem value="CRITICAL">Critical</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  {/* Description for BUG */}
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">Defect Description <span className="text-red-500">*</span></FormLabel>
                        <FormControl><Textarea {...field} placeholder="Provide detailed description of the bug" rows={2} className="text-sm" value={field.value ?? ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {(watchedBugType === 'DEFECT' || watchedBugType === 'PROD_INCIDENT') && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2 pt-2 border-t border-blue-200">
                      <FormField
                        control={form.control}
                        name="currentBehavior"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-sm">Current Behavior <span className="text-red-500">*</span></FormLabel>
                            <FormControl><Textarea {...field} placeholder="What is happening?" rows={2} className="text-sm" value={field.value ?? ""} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="expectedBehavior"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-sm">Expected Behavior <span className="text-red-500">*</span></FormLabel>
                            <FormControl><Textarea {...field} placeholder="What should happen?" rows={2} className="text-sm" value={field.value ?? ""} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  )}

                  {/* Screenshot upload for BUG */}
                  <div className="space-y-2 mt-4">
                    <FormLabel className="text-sm font-semibold">Screenshot / Attachment (Optional)</FormLabel>
                    <div
                      className="border-2 border-dashed rounded-lg p-4 text-center cursor-pointer hover:border-blue-400 bg-white hover:bg-neutral-50 transition-colors"
                      onClick={() => document.getElementById('screenshot-upload')?.click()}
                    >
                      <input id="screenshot-upload" type="file" accept="image/*, application/pdf" className="hidden" onChange={e => {
                        const file = e.target.files?.[0];
                        if (file) { setSelectedAttachmentFile(file); }
                      }} />
                      {selectedAttachmentFile ? (
                        <div className="flex flex-col items-center gap-1">
                          <span className="text-green-600 font-bold">✓ Selected:</span>
                          <span className="text-sm">{selectedAttachmentFile.name}</span>
                        </div>
                      ) : (
                        <p className="font-medium text-sm text-neutral-500">Click to upload screenshot</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* STORY complexity */}
              {watchedType === 'STORY' && (
                <FormField
                  control={form.control}
                  name="priority"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Efforts</FormLabel>
                      <Select value={field.value ?? "MEDIUM"} onValueChange={field.onChange}>
                        <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="LOW">Simple</SelectItem>
                          <SelectItem value="MEDIUM">Medium</SelectItem>
                          <SelectItem value="HIGH">Semi-complex</SelectItem>
                          <SelectItem value="CRITICAL">Complex</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}


              {/* Non-EPIC fields: Assignee, Parent, Status, Estimates, Dates */}
              {watchedType !== 'EPIC' && (
                <>
                  {watchedType !== 'FEATURE' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="assigneeId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Assignee</FormLabel>
                            <FormControl>
                              <Combobox
                                options={assigneeOptions}
                                value={field.value?.toString() || "unassigned"}
                                onValueChange={v => field.onChange(v === "unassigned" ? null : v)}
                                disabled={!(['TASK', 'BUG'].includes(watchedType) ? hasFeature('change_assignee_task_bug') : hasFeature('change_assignee_epic_feature_story'))}
                              />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="status"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Status <span className="text-destructive">*</span></FormLabel>
                            <Select value={field.value} onValueChange={field.onChange}>
                              <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                              <SelectContent>
                                <SelectItem value="TODO">To Do</SelectItem>
                                <SelectItem value="IN_PROGRESS">In Progress</SelectItem>
                                <SelectItem value="ON_HOLD">On Hold</SelectItem>
                                <SelectItem value="DONE">Done</SelectItem>
                              </SelectContent>
                            </Select>
                          </FormItem>
                        )}
                      />
                    </div>
                  )}


                  {/* For FEATURE & STORY: Dates (hidden when auto-create on), then Estimate */}
                  {(watchedType === 'FEATURE' || watchedType === 'STORY') && (
                    <>
                      {!watchedAutoCreate && (
                        <div className="grid grid-cols-2 gap-4">
                          <FormField control={form.control} name="startDate" render={({ field }) => (
                            <FormItem><FormLabel>Scheduled Start Date</FormLabel><FormControl><Input {...field} type="date" value={field.value || ""} /></FormControl></FormItem>
                          )} />
                          <FormField control={form.control} name="endDate" render={({ field }) => (
                            <FormItem><FormLabel>Scheduled End Date</FormLabel><FormControl><Input {...field} type="date" value={field.value || ""} /></FormControl></FormItem>
                          )} />
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-4">
                        <FormField control={form.control} name="estimate" render={({ field }) => (
                          <FormItem>
                            <FormLabel>Estimated Hours <span className="text-destructive">*</span></FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                placeholder={watchedAutoCreate ? "Sum of template task hours" : "Auto-calculated from dates"}
                                readOnly
                                className="bg-muted"
                              />
                            </FormControl>
                            <p className="text-xs text-muted-foreground">
                              {watchedAutoCreate
                                ? `Auto-summed from template task hours (${selectedTemplateTotalHours}h)`
                                : "Auto-calculated: Working days (Mon–Fri) × 9 hrs"}
                            </p>
                            <FormMessage />
                          </FormItem>
                        )} />
                        <FormField control={form.control} name="actualHours" render={({ field }) => (
                          <FormItem>
                            <FormLabel>Actual Hours</FormLabel>
                            <FormControl><Input {...field} placeholder="Hours" disabled={watchedStatus !== "DONE"} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                      </div>
                    </>
                  )}

                  {/* For non-FEATURE/non-STORY: Original order (Estimate first, then Dates) */}
                  {watchedType !== 'FEATURE' && watchedType !== 'STORY' && (
                    <>
                      <div className="grid grid-cols-2 gap-4">
                        <FormField control={form.control} name="estimate" render={({ field }) => (
                          <FormItem>
                            <FormLabel>Estimated Hours <span className="text-destructive">*</span></FormLabel>
                            <FormControl><Input {...field} placeholder="Value" /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                        <FormField control={form.control} name="actualHours" render={({ field }) => (
                          <FormItem>
                            <FormLabel>Actual Hours</FormLabel>
                            <FormControl><Input {...field} placeholder="Hours" disabled={watchedStatus !== "DONE"} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                      </div>
                      {!['TASK', 'BUG'].includes(watchedType) && (
                        <div className="grid grid-cols-2 gap-4">
                          <FormField control={form.control} name="startDate" render={({ field }) => (
                            <FormItem><FormLabel>Scheduled Start Date</FormLabel><FormControl><Input {...field} type="date" value={field.value || ""} /></FormControl></FormItem>
                          )} />
                          <FormField control={form.control} name="endDate" render={({ field }) => (
                            <FormItem><FormLabel>Scheduled End Date</FormLabel><FormControl><Input {...field} type="date" value={field.value || ""} /></FormControl></FormItem>
                          )} />
                        </div>
                      )}
                    </>
                  )}
                </>
              )}

              {/* Footer */}
              <div className="flex justify-end gap-2 pt-4 border-t sticky bottom-0">
                <Button variant="outline" type="button" onClick={onClose}>Cancel</Button>
                <Button type="submit">Create Work Item</Button>
              </div>

            </form>
          </Form>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

