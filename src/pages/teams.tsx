import React, { useState, useEffect, useCallback } from "react";

import { TeamCard } from "@/components/teams/team-card";
import { CreateTeam } from "@/components/teams/create-team";
import { InviteModal } from "@/components/modals/invite-modal";
import { ManageTeamModal } from "@/components/modals/manage-team-modal";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useModal } from "@/hooks/use-modal";
import { useToast } from "@/hooks/use-toast";
import { 
  Users, 
  PlusCircle, 
  Search, 
  UserPlus, 
  UserRound,
  RefreshCw,
  Mail,
  Send,
} from "lucide-react";
import { Team, User, Project } from "@/types/schema";
import { queryClient } from "@/lib/queryClient";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { projectStore, teamStore, userStore, teamMemberStore, getLocalUser, refreshStore } from "@/lib/local-store";
import { supabaseCustom } from "@/lib/supabase-custom";
import { supabase } from "@/integrations/supabase/client";
import { buildInviteUrl } from "@/lib/invite-token";
import { useDemoMode } from "@/hooks/useDemoMode";
import { DEMO_INVITATIONS } from "@/lib/demo-data";

interface Invitation {
  id: number;
  email: string;
  full_name: string | null;
  team_id: number | null;
  team_role: string | null;
  global_role: string | null;
  invited_by: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export default function Teams() {
  const { isDemoMode } = useDemoMode();
  const { toast } = useToast();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [showManageTeam, setShowManageTeam] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const { modalType, openModal, closeModal, isOpen } = useModal();
  
  const refresh = async () => {
    await refreshStore(true);
    setRefreshKey(k => k + 1);
  };

  useEffect(() => {
    const handleStoreChange = () => setRefreshKey(k => k + 1);
    window.addEventListener("store-change", handleStoreChange);
    return () => window.removeEventListener("store-change", handleStoreChange);
  }, []);
  
  // Use local data
  const currentUser = getLocalUser();
  const teams = teamStore.all();
  const projects = projectStore.all();
  const users = userStore.all();

  const isAdminOrScrum = currentUser?.role === 'ADMIN' || currentUser?.role === 'SCRUM_MASTER';

  const fetchInvitations = useCallback(async () => {
    if (isDemoMode) {
      setInvitations(DEMO_INVITATIONS as Invitation[]);
      return;
    }
    setInvitationsLoading(true);
    try {
      const { data, error } = await supabaseCustom
        .from("invitations")
        .select("*")
        .order("created_at", { ascending: false });
      if (!error && data) setInvitations(data as Invitation[]);
    } catch (e) {
      console.error("Error fetching invitations:", e);
    } finally {
      setInvitationsLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    if (isAdminOrScrum) fetchInvitations();
  }, [isAdminOrScrum, refreshKey, fetchInvitations]);

  const [resendingId, setResendingId] = useState<number | null>(null);

  const resendInvitation = async (inv: Invitation) => {
    setResendingId(inv.id);
    try {
      const team = teams.find(t => t.id === inv.team_id);
      const roleLabels: Record<string, string> = {
        MEMBER: "Team Member",
        LEAD: "Team Lead",
        MANAGER: "Project Manager",
        ADMIN: "Administrator",
      };
      const loginUrl = buildInviteUrl(window.location.origin, inv.email);
      const { data: { session: extSession } } = await supabaseCustom.auth.getSession();
      const extToken = extSession?.access_token;

      const { data: emailData, error: emailError } = await supabase.functions.invoke("send-email", {
        body: {
          templateName: "invitation",
          recipientEmail: inv.email,
          externalAuthToken: extToken,
          templateData: {
            teamName: team?.name || "the team",
            role: roleLabels[inv.team_role || "MEMBER"] || inv.team_role || "Team Member",
            loginUrl,
            expiryMinutes: 30,
          },
        },
      });

      if (emailError) {
        console.error("Function error:", emailError);
        // Try to get message from error body if it exists
        let errorMsg = emailError.message;
        try {
          const body = await emailError.context?.json();
          if (body?.error) errorMsg = body.error;
        } catch (e) {}
        throw new Error(errorMsg);
      }

      // Bump updated_at so the list reflects the resend
      await supabaseCustom
        .from("invitations")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", inv.id);

      toast({
        title: "Invitation resent",
        description: `A fresh 30-minute invite link was sent to ${inv.email}.`,
      });
      fetchInvitations();
    } catch (e: any) {
      console.error("Resend failed:", e);
      toast({
        title: "Could not resend invitation",
        description: e?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setResendingId(null);
    }
  };

  const filteredTeams = teams.filter(team => 
    team.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    team.description?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredUsers = users.filter(u => {
    const searchLower = userSearchQuery.toLowerCase();
    return (
      u.fullName.toLowerCase().includes(searchLower) ||
      u.email.toLowerCase().includes(searchLower) ||
      u.username.toLowerCase().includes(searchLower) ||
      u.role.toLowerCase().includes(searchLower)
    );
  });

  const activeUsers = filteredUsers.filter(u => u.isActive);
  const inactiveUsers = filteredUsers.filter(u => !u.isActive);

  const toggleUserStatus = async (user: User) => {
    const nextIsActive = !user.isActive;
    setUpdatingUserId(String(user.id));
    try {
      const { data, error } = await supabase
        .from("profiles")
        .update({ is_active: nextIsActive, updated_at: new Date().toISOString() })
        .eq("id", String(user.id))
        .select("id, is_active")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new Error("No profile was updated. Apply the latest database migration and try again.");
      }

      await refreshStore(true);
      toast({
        title: "Status Updated",
        description: `${user.fullName} is now ${nextIsActive ? 'active' : 'inactive'}.`,
      });
    } catch (error: any) {
      console.error("Failed to update user status:", error);
      toast({
        title: "Could not update status",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setUpdatingUserId(null);
    }
  };

  const getStatusBadge = (status: string) => {
    const map: Record<string, { label: string; className: string }> = {
      PENDING: { label: "Pending Sign-Up", className: "bg-yellow-100 text-yellow-800 border-yellow-200" },
      SIGNED_UP: { label: "Signed Up (Unverified)", className: "bg-blue-100 text-blue-800 border-blue-200" },
      CONFIRMED: { label: "Email Confirmed", className: "bg-indigo-100 text-indigo-800 border-indigo-200" },
      ACTIVE: { label: "Active", className: "bg-green-100 text-green-800 border-green-200" },
    };
    const info = map[status] || { label: status, className: "" };
    return <Badge variant="outline" className={cn("text-xs font-medium", info.className)}>{info.label}</Badge>;
  };

  const UserCard = ({ user }: { user: User }) => (
    <Card 
      className={cn(
        "mb-3 transition-colors cursor-pointer border shadow-sm",
        user.isActive ? "bg-background hover:bg-accent/50" : "bg-muted/30 hover:bg-muted/50 opacity-75"
      )}
    >
      <CardContent className="p-4 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="relative">
            <Avatar className={cn("h-12 w-12 border", !user.isActive && "grayscale")}>
              <AvatarImage src={user.avatarUrl || undefined} />
              <AvatarFallback className={cn(
                "font-bold",
                user.isActive ? "bg-primary/5 text-primary" : "bg-muted text-muted-foreground"
              )}>
                {user.fullName.split(' ').map(n => n[0]).join('').toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className={cn(
              "absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-background",
              user.isActive ? "bg-green-500" : "bg-gray-400"
            )} />
          </div>
          <div className="flex flex-col">
            <span className={cn(
              "font-bold text-lg leading-tight",
              user.isActive ? "text-foreground" : "text-muted-foreground"
            )}>{user.fullName}</span>
            <span className="text-sm text-muted-foreground">{user.email}</span>
          </div>
        </div>
        <div className="flex items-center gap-6">
          <Badge variant="secondary" className="font-semibold px-4 py-1.5 rounded-full bg-muted/50 text-muted-foreground border-none">
            {user.role}
          </Badge>
          {isAdminOrScrum && (
            <Button 
              variant="ghost" 
              size="sm" 
              className={cn(
                "h-8 w-8 p-0 rounded-full",
                user.isActive ? "text-red-500 hover:text-red-600 hover:bg-red-50" : "text-green-500 hover:text-green-600 hover:bg-green-50"
              )}
              disabled={updatingUserId === String(user.id)}
              onClick={(e) => { e.stopPropagation(); toggleUserStatus(user); }}
              title={user.isActive ? "Deactivate user" : "Activate user"}
            >
              <UserRound className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );

  return (
    <>
      <div className="p-6">
            <div className="mb-4">
              <h1 className="text-2xl font-semibold mb-1">Team Management</h1>
              <p className="text-neutral-600 text-sm">Manage your teams, members, and organizational users</p>
            </div>

            <Tabs defaultValue="teams" className="w-full">
              <TabsList className="bg-muted/30 p-1 mb-4">
                <TabsTrigger value="teams" className="px-8 py-2">
                  <Users className="h-4 w-4 mr-2" />
                  Teams ({teams.length})
                </TabsTrigger>
                {isAdminOrScrum && (
                  <TabsTrigger value="users" className="px-8 py-2">
                    <UserRound className="h-4 w-4 mr-2" />
                    All Users ({users.length})
                  </TabsTrigger>
                )}
                {isAdminOrScrum && (
                  <TabsTrigger value="invitations" className="px-8 py-2">
                    <Mail className="h-4 w-4 mr-2" />
                    Invitations Sent ({invitations.length})
                  </TabsTrigger>
                )}
              </TabsList>

              <TabsContent value="teams" className="focus-visible:outline-none">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={16} />
                    <Input
                      className="pl-9 w-[300px]"
                      placeholder="Search teams..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <div className="flex gap-3">
                    {isAdminOrScrum && (
                      <Button variant="outline" onClick={() => openModal("inviteMembers")}>
                        <UserPlus className="h-4 w-4 mr-2" />
                        Invite
                      </Button>
                    )}
                    {isAdminOrScrum && (
                      <Button onClick={() => openModal("createTeam")}>
                        <PlusCircle className="h-4 w-4 mr-2" />
                        New Team
                      </Button>
                    )}
                  </div>
                </div>

                {filteredTeams.length === 0 ? (
                  <div className="text-center py-20 bg-muted/5 rounded-xl border border-dashed">
                    <Users className="h-12 w-12 text-neutral-300 mx-auto mb-4" />
                    <h3 className="text-lg font-medium mb-2">No teams found</h3>
                    <p className="text-neutral-500">Try adjusting your search query</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                     {filteredTeams.map(team => (
                      <TeamCard
                        key={team.id}
                        team={team}
                        creator={users.find(u => u.id === team.createdBy)}
                        members={teamMemberStore.usersForTeam(team.id)}
                        projectCount={projects.filter(p => p.teamId === team.id).length}
                        currentUser={currentUser}
                        onMembersChange={refresh}
                        onTeamDeleted={refresh}
                      />
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="users" className="focus-visible:outline-none">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8">
                  <div className="flex items-center gap-4">
                    <div className="flex gap-4 text-sm font-medium">
                      <span className="text-muted-foreground">Active: <span className="text-foreground font-bold">{users.filter(u => u.isActive).length}</span></span>
                      <span className="text-muted-foreground">Inactive: <span className="text-foreground font-bold">{users.filter(u => !u.isActive).length}</span></span>
                    </div>
                    <Button variant="outline" size="sm" onClick={refresh} title="Refresh users">
                      <RefreshCw className="h-4 w-4 mr-1" />
                      Refresh
                    </Button>
                  </div>
                  <div className="relative w-full md:w-[400px]">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input 
                      placeholder="Search users..." 
                      className="pl-10 bg-background"
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  <Tabs defaultValue="all_list" className="w-full">
                    <TabsList className="bg-transparent border-b rounded-none w-full justify-start h-auto p-0 mb-6">
                      <TabsTrigger value="all_list" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-6 py-3">
                        All ({filteredUsers.length})
                      </TabsTrigger>
                      <TabsTrigger value="active_list" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-6 py-3">
                        Active ({activeUsers.length})
                      </TabsTrigger>
                      <TabsTrigger value="inactive_list" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-6 py-3">
                        Inactive ({inactiveUsers.length})
                      </TabsTrigger>
                    </TabsList>
                    
                    <TabsContent value="all_list" className="space-y-3">
                      {filteredUsers.map(user => <UserCard key={user.id} user={user} />)}
                    </TabsContent>
                    
                    <TabsContent value="active_list" className="space-y-3">
                      {activeUsers.map(user => <UserCard key={user.id} user={user} />)}
                    </TabsContent>
                    
                    <TabsContent value="inactive_list" className="space-y-3">
                      {inactiveUsers.map(user => <UserCard key={user.id} user={user} />)}
                    </TabsContent>
                  </Tabs>
                </div>
              </TabsContent>

              <TabsContent value="invitations" className="focus-visible:outline-none">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8">
                  <div className="flex items-center gap-4">
                    <div className="flex gap-4 text-sm font-medium">
                      <span className="text-muted-foreground">Total: <span className="text-foreground font-bold">{invitations.length}</span></span>
                      <span className="text-muted-foreground">Pending: <span className="text-foreground font-bold">{invitations.filter(i => i.status === 'PENDING').length}</span></span>
                      <span className="text-muted-foreground">Active: <span className="text-foreground font-bold">{invitations.filter(i => i.status === 'ACTIVE').length}</span></span>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => { fetchInvitations(); refresh(); }} title="Refresh invitations">
                      <RefreshCw className={cn("h-4 w-4 mr-1", invitationsLoading && "animate-spin")} />
                      Refresh
                    </Button>
                  </div>
                </div>

                {invitationsLoading ? (
                  <div className="space-y-3">
                    {[1,2,3].map(i => <Skeleton key={i} className="h-16 w-full" />)}
                  </div>
                ) : invitations.length === 0 ? (
                  <div className="text-center py-20 bg-muted/5 rounded-xl border border-dashed">
                    <Mail className="h-12 w-12 text-muted-foreground/30 mx-auto mb-4" />
                    <h3 className="text-lg font-medium mb-2">No invitations sent yet</h3>
                    <p className="text-muted-foreground">Use the Invite button to send team invitations</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {invitations.map(inv => (
                      <Card key={inv.id} className="transition-colors hover:bg-accent/50">
                        <CardContent className="p-4 flex items-center justify-between">
                          <div className="flex items-center gap-4">
                            <Avatar className="h-10 w-10 border">
                              <AvatarFallback className="bg-primary/5 text-primary font-bold">
                                {inv.email.substring(0, 2).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            <div className="flex flex-col">
                              <span className="font-semibold">{inv.email}</span>
                              <span className="text-xs text-muted-foreground">
                                Invited on {new Date(inv.created_at).toLocaleString()} · Team Role: {inv.team_role || 'MEMBER'}
                                {inv.team_id ? ` · Team: ${teams.find(t => t.id === inv.team_id)?.name || inv.team_id}` : ''}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            {(() => {
                              const matchingUser = users.find(u => u.email.toLowerCase() === inv.email.toLowerCase());
                              let effectiveStatus = inv.status;
                              if (matchingUser && matchingUser.isActive) {
                                effectiveStatus = 'ACTIVE';
                              } else if (matchingUser && !matchingUser.isActive) {
                                effectiveStatus = 'SIGNED_UP'; // Or some other "inactive" status
                              }
                              return getStatusBadge(effectiveStatus);
                            })()}
                            {inv.status === 'PENDING' && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => resendInvitation(inv)}
                                disabled={resendingId === inv.id}
                                title="Send a new invitation link (valid for 30 minutes)"
                              >
                                <Send className={cn("h-3.5 w-3.5 mr-1", resendingId === inv.id && "animate-pulse")} />
                                {resendingId === inv.id ? 'Sending…' : 'Resend'}
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </div>

      <CreateTeam
        isOpen={isOpen && modalType === "createTeam"}
        onClose={closeModal}
        onSuccess={() => { refresh(); }}
        userId={currentUser?.id || 1}
      />
      
      <InviteModal
        isOpen={isOpen && modalType === "inviteMembers"}
        onClose={closeModal}
        teams={teams}
        onCreateTeam={async (name) => { refresh(); return { name } as any; }}
      />

      <ManageTeamModal
        isOpen={showManageTeam}
        onClose={() => setShowManageTeam(false)}
      />
    </>
  );
}
