// Both restore paths replace all records in one transaction. The browser
// additionally checks the catalog versions inside that same transaction.
export async function restoreRecords(db, snapshot, revisions) {
  const { themeRevision = 0, contentRevision = 0 } = revisions || {};
  const statements = [];
  function queueSQL(sql) {
    const statement = db.prepare(sql);
    return (...args) => statements.push(statement.bind(...args));
  }
  if (revisions) {
    // The guard table requires valid=1 and is cleared immediately below.
    queueSQL(`INSERT INTO admin_user_action_guard(id,valid) SELECT ?,
      COALESCE((SELECT revision FROM theme_catalog WHERE id='active'),0)=?
      AND COALESCE((SELECT revision FROM challenge_catalog WHERE id='active'),0)=?`)(
      crypto.randomUUID(),
      themeRevision,
      contentRevision,
    );
  }
  for (const table of [
    "admin_user_action_guard",
    "deleted_accounts",
    "notification_reads",
    "notification_recipients",
    "notifications",
    "ctfd_imports",
    "instructor_messages",
    "answer_attempts",
    "scoreboard_settings",
    "challenge_settings",
    "registration_settings",
    "team_messages",
    "chat_history_settings",
    "personal_chat_mutes",
    "personal_chat_settings",
    "team_social_settings",
    "player_presence",
    "presence_settings",
    "sessions",
    "written_responses",
    "discovered_challenges",
    "challenge_cutscenes",
    "entity_activations",
    "entity_dialogue_progress",
    "entity_dialogue_outputs",
    "entity_emoji_discoveries",
    "earned_rewards",
    "unlocked_transports",
    "solved",
    "purchased_hints",
    "team_point_awards",
    "team_members",
    "teams",
    "team_settings",
    "students",
    "challenge_catalog",
    "theme_catalog",
  ])
    queueSQL(`DELETE FROM ${table}`)();
  const insert = queueSQL(
    "INSERT INTO students(id,username,hash,salt,hero,role,disabled,managed,provisioned,revision,spawn,muted,hero_selected) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
  );
  for (const a of snapshot.accounts)
    insert(
      a.id,
      a.username,
      a.hash,
      a.salt,
      a.hero,
      a.role,
      a.disabled,
      1,
      1,
      a.revision,
      a.spawn ? JSON.stringify(a.spawn) : null,
      a.muted,
      a.heroSelected,
    );
  for (const a of snapshot.deletedAccounts)
    queueSQL("INSERT INTO deleted_accounts(username,deleted_at) VALUES(?,?)")(a.username, a.deleted_at);
  for (const r of snapshot.chatHistorySettings)
    queueSQL("INSERT INTO chat_history_settings(user,cleared_through) VALUES(?,?)")(
      r.user,
      r.cleared_through,
    );
  for (const r of snapshot.personalChatSettings)
    queueSQL("INSERT INTO personal_chat_settings(user,mute_all,revision) VALUES(?,?,?)")(
      r.user,
      r.mute_all,
      r.revision,
    );
  for (const r of snapshot.personalChatMutes)
    queueSQL("INSERT INTO personal_chat_mutes(user,target,muted) VALUES(?,?,?)")(r.user, r.target, r.muted);
  for (const t of snapshot.teams)
    queueSQL("INSERT INTO teams(id,name,name_key,hash,salt,muted,disabled,revision) VALUES(?,?,?,?,?,?,?,?)")(
      t.id,
      t.name,
      t.name_key,
      t.hash,
      t.salt,
      t.muted,
      t.disabled,
      t.revision,
    );
  const insertGift = queueSQL(
    "INSERT INTO team_point_awards(id,team,points,comment,awarded_by,created_at) VALUES(?,?,?,?,?,?)",
  );
  for (const a of snapshot.teamPointAwards)
    insertGift(a.id, a.team, a.points, a.comment, a.awarded_by, a.created_at);
  for (const m of snapshot.teamMembers)
    queueSQL("INSERT INTO team_members(user,team) VALUES(?,?)")(m.user, m.team);
  queueSQL("INSERT INTO team_settings(id,max_members) VALUES('active',?)")(
    snapshot.teamMaxMembers ?? snapshot.config.teams.maxMembers,
  );
  queueSQL("INSERT INTO presence_settings(id,visibility,revision) VALUES('active',?,1)")(
    snapshot.playerVisibility || snapshot.config.presence.visibility,
  );
  queueSQL("INSERT INTO challenge_settings(id,visibility,revision) VALUES('active',?,1)")(
    snapshot.challengeSettings?.visibility || "all",
  );
  queueSQL("INSERT INTO registration_settings(id,allow_registration,revision) VALUES('active',?,?)")(
    +(snapshot.registrationSettings?.allowRegistration ?? snapshot.config.accounts.allowRegistration),
    snapshot.registrationSettings?.revision || 1,
  );
  const scoreSettings = snapshot.scoreboardSettings || {
    visibility: "all",
    mode: "individual",
  };
  queueSQL("INSERT INTO scoreboard_settings(id,visibility,mode,revision) VALUES('active',?,?,1)")(
    scoreSettings.visibility,
    scoreSettings.mode,
  );
  const instructorInsert = queueSQL(
    "INSERT INTO instructor_messages(id,sender_user,team,sender,text,created_at) VALUES(?,?,?,?,?,?)",
  );
  for (const m of snapshot.instructorMessages)
    instructorInsert(m.id, m.sender_user, m.team, m.sender, m.text, m.created_at);
  const discovered = queueSQL("INSERT INTO discovered_challenges(user,challenge) VALUES(?,?)");
  for (const d of snapshot.discoveries) discovered(d.user, d.challenge);
  const activation = queueSQL("INSERT INTO entity_activations(user,entity) VALUES(?,?)");
  for (const a of snapshot.entityActivations) activation(a.user, a.entity);
  const dialogueProgress = queueSQL(
    "INSERT INTO entity_dialogue_progress(user,entity,session,node,text,path,completed) VALUES(?,?,?,?,?,?,?)",
  );
  for (const p of snapshot.entityDialogueProgress)
    dialogueProgress(p.user, p.entity, p.session, p.node, p.text, p.path, p.completed);
  const dialogueOutput = queueSQL("INSERT INTO entity_dialogue_outputs(user,entity,node) VALUES(?,?,?)");
  for (const p of snapshot.entityDialogueOutputs) dialogueOutput(p.user, p.entity, p.node);
  const emojiDiscovery = queueSQL(
    "INSERT INTO entity_emoji_discoveries(user,entity,emoji,discovered_at) VALUES(?,?,?,?)",
  );
  for (const p of snapshot.entityEmojiDiscoveries) emojiDiscovery(p.user, p.entity, p.emoji, p.discovered_at);
  const cutscene = queueSQL("INSERT INTO challenge_cutscenes(user,challenge,phase) VALUES(?,?,?)");
  for (const c of snapshot.cutscenes) cutscene(c.user, c.challenge, c.phase);
  const features = snapshot.teamFeatures || snapshot.config.teams.features;
  const everyone = features.everyone || features;
  queueSQL(
    "INSERT INTO team_social_settings(id,names,scores,messaging,everyone_names,everyone_scores,everyone_messaging,revision) VALUES('active',?,?,?,?,?,?,1)",
  )(
    +features.names,
    +features.scores,
    +features.messaging,
    +everyone.names,
    +everyone.scores,
    +everyone.messaging,
  );
  const insertMessage = queueSQL(
    "INSERT INTO team_messages(id,sender_user,sender_team,recipient_team,recipient_user,sender,text,created_at) VALUES(?,?,?,?,?,?,?,?)",
  );
  for (const m of snapshot.teamMessages)
    insertMessage(
      m.id,
      m.sender_user,
      m.sender_team,
      m.recipient_team,
      m.recipient_user,
      m.sender,
      m.text,
      m.created_at,
    );
  const solved = queueSQL("INSERT INTO solved(user,challenge,points) VALUES(?,?,?)");
  for (const r of snapshot.solved) solved(r.user, r.challenge, r.points);
  const rewards = queueSQL("INSERT INTO earned_rewards(user,challenge,payload) VALUES(?,?,?)");
  for (const r of snapshot.earnedRewards) rewards(r.user, r.challenge, JSON.stringify(r.rewards));
  // Older backups retain their completed scores without awarding new inventory retroactively.
  queueSQL(
    `INSERT OR IGNORE INTO earned_rewards(user,challenge,payload) SELECT user,challenge,'{"keys":[],"incantations":[]}' FROM solved`,
  )();
  const unlocks = queueSQL("INSERT INTO unlocked_transports(user,transport,signature) VALUES(?,?,?)");
  for (const r of snapshot.unlockedTransports) unlocks(r.user, r.transport, r.signature);
  for (const r of snapshot.writtenResponses)
    queueSQL(
      "INSERT INTO written_responses(user,challenge,answer,question,object,max_points,rewards_payload,hint_cost,submitted_at,submitted_team,revision,grade,feedback,reviewer,graded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )(
      r.user,
      r.challenge,
      r.answer,
      r.question,
      r.object,
      r.maxPoints,
      JSON.stringify(r.rewards),
      r.hintCost,
      r.submittedAt,
      r.submittedTeam ?? null,
      r.revision,
      r.grade,
      r.feedback,
      r.reviewer,
      r.gradedAt,
    );
  for (const n of snapshot.notifications)
    queueSQL(
      "INSERT INTO notifications(id,title,body,author,scope,targets,created_at) VALUES(?,?,?,?,?,?,?)",
    )(n.id, n.title, n.body, n.author, n.scope, n.targets, n.created_at);
  for (const n of snapshot.notificationRecipients)
    queueSQL("INSERT INTO notification_recipients(notification,username) VALUES(?,?)")(
      n.notification,
      n.username,
    );
  for (const n of snapshot.notificationReads)
    queueSQL("INSERT INTO notification_reads(notification,user,read_at) VALUES(?,?,?)")(
      n.notification,
      n.user,
      n.read_at,
    );
  for (const n of snapshot.ctfdImports)
    queueSQL("INSERT INTO ctfd_imports(id,digest,created_at,report) VALUES(?,?,?,?)")(
      n.id,
      n.digest,
      n.created_at,
      n.report,
    );
  const attempts = queueSQL(
    "INSERT INTO answer_attempts(id,user,challenge,answer,question,object,correct,submitted_team,submitted_at) VALUES(?,?,?,?,?,?,?,?,?)",
  );
  for (const a of snapshot.answerAttempts)
    attempts(
      a.id,
      a.user,
      a.challenge,
      a.answer,
      a.question,
      a.object,
      a.correct,
      a.submitted_team,
      a.submitted_at,
    );
  const hints = queueSQL(
    "INSERT INTO purchased_hints(user,challenge,hint,cost,reward_cost,paid_upfront,purchased_at) VALUES(?,?,?,?,?,?,?)",
  );
  for (const r of snapshot.purchasedHints)
    hints(r.user, r.challenge, r.hint, r.cost, JSON.stringify(r.rewardCost), +r.paidUpfront, r.purchasedAt ?? null);
  queueSQL("INSERT INTO challenge_catalog(id,payload,revision) VALUES('active',?,?)")(
    JSON.stringify(snapshot.challenges),
    contentRevision + 1,
  );
  if (snapshot.theme)
    queueSQL("INSERT INTO theme_catalog(id,payload,revision) VALUES('active',?,?)")(
      JSON.stringify(snapshot.theme),
      themeRevision + 1,
    );
  await db.batch(statements);
}
